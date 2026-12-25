import { expect, type Page } from "@playwright/test";

export const DEFAULT_PASSWORD = "Atlas!Demo2026";
export const MOCK_OLLAMA_MODEL = "atlas-demo:latest";

export type TestAccount = {
  name: string;
  email: string;
  password: string;
};

export function uniqueEmail(prefix = "atlas.e2e"): string {
  const stamp = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  return `${prefix}+${stamp}@example.com`;
}

/** Fails the test if the browser reports an uncaught exception. */
export function trackPageErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (error) => {
    errors.push(`${error.name}: ${error.message}`);
  });
  return errors;
}

export async function expectNoPageErrors(errors: string[]): Promise<void> {
  expect(errors, `Uncaught browser errors:\n${errors.join("\n")}`).toEqual([]);
}

/** Lets React flush effects after a network response before the next action. */
export async function waitForPaint(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }),
  );
}

export async function createAccount(
  page: Page,
  options: Partial<TestAccount> = {},
): Promise<TestAccount> {
  const account: TestAccount = {
    name: options.name ?? "Ada Lovelace",
    email: options.email ?? uniqueEmail(),
    password: options.password ?? DEFAULT_PASSWORD,
  };

  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible();
  // The segmented control is server-rendered, so a click issued before React
  // hydrates is ignored. Retrying the click is safe: selecting the already
  // active "Create account" mode is a no-op.
  await expect(async () => {
    await page.getByRole("radio", { name: "Create account" }).click();
    await expect(page.getByRole("heading", { name: "Create your account" })).toBeVisible({
      timeout: 1000,
    });
  }).toPass({ timeout: 15_000 });

  await page.getByLabel("Full name").fill(account.name);
  await page.getByLabel("Email address").fill(account.email);
  await page.getByLabel("Password", { exact: true }).fill(account.password);
  await page.getByRole("button", { name: "Create account" }).click();

  await expect(page.getByRole("textbox", { name: "Message Atlas" })).toBeVisible({
    timeout: 15_000,
  });
  await expect(page.getByRole("button", { name: `Account menu for ${account.email}` })).toBeVisible();
  return account;
}

export async function openAccountPage(
  page: Page,
  email: string,
  label: "My account" | "Settings" | "Models" | "Usage",
): Promise<void> {
  await page.getByRole("button", { name: `Account menu for ${email}` }).click();
  await page.getByRole("link", { name: label, exact: true }).click();
}

/**
 * Selects the deterministic Ollama model through the Models page UI, saves the
 * preference, then opens a fresh chat and waits for the saved provider/model to
 * finish loading.
 */
export async function configureOllamaModel(page: Page, email: string): Promise<void> {
  await openAccountPage(page, email, "Models");
  await expect(page).toHaveURL(/\/models$/);
  await expect(page.getByRole("heading", { name: "Models", exact: true })).toBeVisible();

  const providerSelect = page.locator("#provider");
  await expect(providerSelect).toBeVisible();
  await expect(providerSelect.locator("option[value='ollama']")).toHaveCount(1);
  await providerSelect.selectOption("ollama");

  await expect(page.getByText("Ready to use.")).toBeVisible();
  const modelSelect = page.locator("#model");
  await expect(modelSelect).toHaveValue(MOCK_OLLAMA_MODEL);

  await page.getByRole("button", { name: "Save model" }).click();
  await expect(page.getByText("Saved.", { exact: true })).toBeVisible();

  const preferencesLoaded = page.waitForResponse(
    (response) =>
      response.url().includes("/api/account/models") &&
      response.request().method() === "GET" &&
      response.ok(),
  );
  await page.goto("/");
  await expect(page.getByRole("textbox", { name: "Message Atlas" })).toBeVisible();
  await preferencesLoaded;
  await waitForPaint(page);
}

export async function sendChatMessage(page: Page, text: string): Promise<void> {
  const composer = page.getByRole("textbox", { name: "Message Atlas" });
  await composer.fill(text);
  await composer.press("Enter");
}

export async function waitForLastAnswer(page: Page, expectedText: string): Promise<void> {
  const answers = page.locator("article").filter({ hasText: expectedText });
  await expect(answers.last()).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("button", { name: "Stop generating" })).toHaveCount(0);
  await expect(page.getByText("Generated", { exact: true }).last()).toBeVisible();
}

/** Sends a message and waits until its streamed answer is rendered. */
export async function chatAndWait(page: Page, prompt: string, expectedText: string): Promise<void> {
  await sendChatMessage(page, prompt);
  await waitForLastAnswer(page, expectedText);
}

export function isConversationSave(response: {
  url(): string;
  request(): { method(): string };
  ok(): boolean;
}): boolean {
  return (
    response.url().includes("/api/conversations") &&
    response.request().method() === "POST" &&
    response.ok()
  );
}

export function isConversationDelete(response: {
  url(): string;
  request(): { method(): string };
}): boolean {
  return (
    response.url().includes("/api/conversations") &&
    response.request().method() === "DELETE"
  );
}

export function parseNdjson(text: string): Array<Record<string, unknown>> {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => JSON.parse(line) as Record<string, unknown>);
}
