import { expect, test } from "@playwright/test";
import {
  DEFAULT_PASSWORD,
  MOCK_OLLAMA_MODEL,
  chatAndWait,
  configureOllamaModel,
  createAccount,
  expectNoPageErrors,
  isConversationDelete,
  isConversationSave,
  openAccountPage,
  parseNdjson,
  sendChatMessage,
  trackPageErrors,
  waitForLastAnswer,
  waitForPaint,
} from "./helpers";

test.describe("Atlas local workspace", () => {
  test("onboards a local account, configures Ollama, and streams a persisted answer", async ({
    page,
  }) => {
    const pageErrors = trackPageErrors(page);
    const account = await createAccount(page, { name: "Ada Lovelace" });
    await configureOllamaModel(page, account.email);

    await expect(page.getByRole("heading", { name: "Ask your documents" })).toBeVisible();

    const streamResponsePromise = page.waitForResponse(
      (response) =>
        response.url().includes("/api/chat/stream") &&
        response.request().method() === "POST",
    );
    const persistedPromise = page.waitForResponse(isConversationSave, { timeout: 20_000 });

    await sendChatMessage(page, "What can Atlas do?");
    await expect(page.getByRole("button", { name: "Stop generating" })).toBeVisible();

    const streamResponse = await streamResponsePromise;
    expect(streamResponse.status()).toBe(200);
    expect(streamResponse.headers()["content-type"]).toContain("application/x-ndjson");
    const requestBody = streamResponse.request().postDataJSON() as {
      provider?: string;
      model?: string;
    };
    expect(requestBody.provider).toBe("ollama");
    expect(requestBody.model).toBe(MOCK_OLLAMA_MODEL);

    const frames = parseNdjson(await streamResponse.text());
    const deltas = frames.filter((frame) => frame.type === "delta");
    expect(deltas.length).toBeGreaterThan(3);
    expect(deltas.every((frame) => typeof frame.text === "string")).toBe(true);

    const result = frames.find((frame) => frame.type === "result");
    if (!result || typeof result.answer !== "string" || typeof result.tokens !== "number") {
      throw new Error(`Expected a valid result frame, received: ${JSON.stringify(result)}`);
    }
    expect(result.answer).toContain("Atlas turns documents into");
    expect(result.answer).toContain("grounded, searchable answers");
    expect(result.tokens).toBeGreaterThan(0);
    expect(result.citations).toEqual([]);
    expect(frames.filter((frame) => frame.type === "error")).toEqual([]);

    const answer = page.locator("article").filter({ hasText: "Atlas turns documents into" });
    await expect(answer).toContainText("grounded, searchable answers");
    await expect(answer).toContainText("OpenAI, Anthropic, Gemini, and Ollama");
    await expect(page.getByText("Generated", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Copy response" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Regenerate response" })).toBeVisible();
    await expect(page.getByText(/\d+ tokens/).last()).toBeVisible();

    // Persistence is debounced after streaming completes.
    await persistedPromise;
    await page.reload();

    await expect(page.getByRole("textbox", { name: "Message Atlas" })).toBeVisible();
    await expect(
      page.getByRole("navigation", { name: "Conversations" }).getByRole("button", {
        name: /What can Atlas do\?/,
      }),
    ).toBeVisible({ timeout: 15_000 });
    await expect(
      page.getByRole("button", { name: "Edit conversation title: What can Atlas do?" }),
    ).toBeVisible();
    await expect(
      page.locator("article").filter({ hasText: "Atlas turns documents into" }),
    ).toBeVisible();
    await expect(page.getByText("Generated", { exact: true })).toBeVisible();

    await expectNoPageErrors(pageErrors);
  });

  test("renames, searches, archives, and deletes conversations and remembers theme", async ({
    page,
  }) => {
    const pageErrors = trackPageErrors(page);
    const account = await createAccount(page, { name: "Grace Hopper" });
    await configureOllamaModel(page, account.email);

    await chatAndWait(page, "What can Atlas do?", "Atlas turns documents into");

    // Rename the conversation from the chat header.
    await page
      .getByRole("button", { name: "Edit conversation title: What can Atlas do?" })
      .click();
    const titleInput = page.getByRole("textbox", { name: "Edit conversation title" });
    await titleInput.fill("Atlas overview");
    const renameSaved = page.waitForResponse(isConversationSave);
    await titleInput.press("Enter");
    await renameSaved;
    await expect(
      page.getByRole("button", { name: "Edit conversation title: Atlas overview" }),
    ).toBeVisible();

    const sidebar = page.getByRole("navigation", { name: "Conversations" });
    await expect(sidebar.getByRole("button", { name: /Atlas overview/ })).toBeVisible();

    // Start a second conversation and send a second prompt.
    await page.getByRole("button", { name: "New chat" }).click();
    await expect(page.getByRole("heading", { name: "Ask your documents" })).toBeVisible();
    const secondSaved = page.waitForResponse(isConversationSave, { timeout: 20_000 });
    const secondStream = page.waitForResponse(
      (response) =>
        response.url().includes("/api/chat/stream") &&
        response.request().method() === "POST",
    );
    await sendChatMessage(page, "How does Atlas protect privacy?");
    await waitForLastAnswer(page, "owner-scoped by default");
    await secondStream;
    await secondSaved;
    await expect(sidebar.getByRole("button", { name: /Atlas overview/ })).toBeVisible();
    await expect(
      sidebar.getByRole("button", { name: /How does Atlas protect privacy\?/ }),
    ).toBeVisible();

    // Search filters the conversation list.
    const search = page.getByRole("searchbox", { name: "Search chats by name" });
    await search.fill("privacy");
    await expect(
      sidebar.getByRole("button", { name: /How does Atlas protect privacy\?/ }),
    ).toBeVisible();
    await expect(sidebar.getByRole("button", { name: /Atlas overview/ })).toHaveCount(0);
    await search.fill("no-such-conversation");
    await expect(page.getByText("No chats match your search.")).toBeVisible();
    await search.fill("");
    await expect(sidebar.getByRole("button", { name: /Atlas overview/ })).toBeVisible();

    // Archive, inspect the Archived filter, then unarchive.
    await sidebar.getByRole("button", { name: "Options for Atlas overview" }).click();
    let archiveSaved = page.waitForResponse(isConversationSave);
    await page.getByRole("menuitem", { name: "Archive chat" }).click();
    await archiveSaved;
    await expect(sidebar.getByRole("button", { name: /Atlas overview/ })).toHaveCount(0);

    await page.getByRole("button", { name: "Filter chats by date" }).click();
    await page.getByRole("option", { name: "Archived", exact: true }).click();
    await expect(sidebar.getByRole("button", { name: /Atlas overview/ })).toBeVisible();

    await sidebar.getByRole("button", { name: "Options for Atlas overview" }).click();
    archiveSaved = page.waitForResponse(isConversationSave);
    await page.getByRole("menuitem", { name: "Unarchive chat" }).click();
    await archiveSaved;
    await expect(sidebar.getByRole("button", { name: /Atlas overview/ })).toHaveCount(0);

    await page.getByRole("button", { name: "Filter chats by date" }).click();
    await page.getByRole("option", { name: "All chats", exact: true }).click();
    await expect(sidebar.getByRole("button", { name: /Atlas overview/ })).toBeVisible();

    // Delete the active conversation. Escape cancels the confirmation first.
    await sidebar
      .getByRole("button", { name: "Options for How does Atlas protect privacy?" })
      .click();
    await page.getByRole("menuitem", { name: "Delete chat" }).click();
    let dialog = page.getByRole("dialog", { name: "Delete this chat?" });
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("permanently removed");
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(
      sidebar.getByRole("button", { name: /How does Atlas protect privacy\?/ }),
    ).toBeVisible();

    await sidebar
      .getByRole("button", { name: "Options for How does Atlas protect privacy?" })
      .click();
    await page.getByRole("menuitem", { name: "Delete chat" }).click();
    dialog = page.getByRole("dialog", { name: "Delete this chat?" });
    await expect(dialog).toBeVisible();
    const deleteResponse = page.waitForResponse(isConversationDelete);
    await dialog.getByRole("button", { name: "Delete chat", exact: true }).click();
    const deleted = await deleteResponse;
    expect(deleted.ok()).toBe(true);
    await expect(dialog).toHaveCount(0);
    await expect(
      sidebar.getByRole("button", { name: /How does Atlas protect privacy\?/ }),
    ).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Ask your documents" })).toBeVisible();

    // Theme toggle applies immediately and persists with the account.
    const themeSaved = page.waitForResponse(
      (response) =>
        response.url().includes("/api/account/preferences") &&
        response.request().method() === "PATCH" &&
        response.ok(),
    );
    await page.getByRole("button", { name: "Switch to dark theme" }).click();
    await themeSaved;
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await expect(page.getByRole("button", { name: "Switch to light theme" })).toBeVisible();

    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await expect(
      page
        .getByRole("navigation", { name: "Conversations" })
        .getByRole("button", { name: /Atlas overview/ }),
    ).toBeVisible({ timeout: 15_000 });
    await expect(
      page
        .getByRole("navigation", { name: "Conversations" })
        .getByRole("button", { name: /How does Atlas protect privacy\?/ }),
    ).toHaveCount(0);

    await expectNoPageErrors(pageErrors);
  });

  test("tests provider connectivity, saves settings, and reports streamed usage", async ({
    page,
  }) => {
    const pageErrors = trackPageErrors(page);
    const account = await createAccount(page, { name: "Katherine Johnson" });
    await configureOllamaModel(page, account.email);

    await chatAndWait(page, "What can Atlas do?", "Atlas turns documents into");

    await openAccountPage(page, account.email, "Settings");
    await expect(page).toHaveURL(/\/settings$/);
    await expect(page.getByRole("heading", { name: "Settings", exact: true })).toBeVisible();

    // Provider connection test calls the real server route and mock Ollama.
    await page.locator("#provider-connection-provider").selectOption("ollama");
    const connectionResponse = page.waitForResponse(
      (response) =>
        response.url().includes("/api/account/models/test") &&
        response.request().method() === "POST",
    );
    await page.getByRole("button", { name: "Test connection" }).click();
    const connected = await connectionResponse;
    expect(connected.status()).toBe(200);
    await expect(connected.json()).resolves.toEqual({ connected: true });
    await expect(page.getByText("Connection successful.", { exact: true })).toBeVisible();

    // Appearance preference switches to dark mode and persists.
    const appearanceSaved = page.waitForResponse(
      (response) =>
        response.url().includes("/api/account/preferences") &&
        response.request().method() === "PATCH" &&
        response.ok(),
    );
    await page.getByRole("button", { name: /^dark theme/ }).click();
    await appearanceSaved;
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await expect(page.getByRole("button", { name: /^dark theme/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    // Runtime settings are stored in this browser per account.
    await page.locator("#chat-temperature").fill("0.7");
    await page.getByRole("button", { name: "Save settings" }).click();
    await expect(page.getByText("Saved in this browser.")).toBeVisible();

    await page.reload();
    await expect(page.getByRole("heading", { name: "Settings", exact: true })).toBeVisible();
    await expect(page.locator("#chat-temperature")).toHaveValue("0.7");
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await expect(page.getByRole("button", { name: /^dark theme/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    // Usage page shows the recorded streaming request, tokens, and zero Ollama cost.
    const usageLoaded = page.waitForResponse(
      (response) =>
        response.url().includes("/api/account/usage") &&
        response.request().method() === "GET" &&
        response.ok(),
    );
    await openAccountPage(page, account.email, "Usage");
    await usageLoaded;
    await expect(page.getByRole("heading", { name: "Model usage" })).toBeVisible();
    await expect(page.getByText("atlas-demo:latest").first()).toBeVisible();
    await expect(page.getByText(/1 request/)).toBeVisible();
    await expect(page.getByText("Requests", { exact: true }).locator("..")).toContainText("1");
    await expect(page.getByText("Tokens", { exact: true }).locator("..")).toContainText(/\d/);
    await expect(page.getByText("Estimated cost", { exact: true }).locator("..")).toContainText(
      "$0.00",
    );

    // Local mode Knowledge Base explains why document uploads are unavailable.
    await page.goto("/knowledge");
    await expect(page.getByRole("heading", { name: "Knowledge Base" })).toBeVisible();
    await expect(
      page.getByText(
        "Document indexing is available when Supabase authentication and storage are configured.",
      ),
    ).toBeVisible();

    await expectNoPageErrors(pageErrors);
  });

  test("validates auth, signs out, protects account pages, and restores sessions", async ({
    page,
  }) => {
    const pageErrors = trackPageErrors(page);

    // Protected pages render the sign-in screen in place instead of redirecting,
    // so a successful sign-in returns the visitor to the page they requested.
    await page.goto("/settings");
    await expect(page).toHaveURL(/\/settings$/);
    await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible();

    const account = await createAccount(page, { name: "Margaret Hamilton" });

    await page.getByRole("button", { name: `Account menu for ${account.email}` }).click();
    const logoutResponse = page.waitForResponse(
      (response) =>
        response.url().includes("/api/auth/local/logout") &&
        response.request().method() === "POST",
    );
    await page.getByRole("button", { name: "Sign out", exact: true }).click();
    await logoutResponse;
    await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible();

    await page.goto("/usage");
    await expect(page).toHaveURL(/\/usage$/);
    await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible();

    // Wrong password is rejected with a clear alert and no session.
    await page.getByLabel("Email address").fill(account.email);
    await page.getByLabel("Password", { exact: true }).fill("WrongPass1!");
    const failedLogin = page.waitForResponse(
      (response) =>
        response.url().includes("/api/auth/local/login") &&
        response.request().method() === "POST",
    );
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    expect((await failedLogin).status()).toBe(401);
    await expect(
      page.getByText("We couldn't sign you in. Check your email and password."),
    ).toBeVisible();
    await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible();

    // Correct credentials sign in to the page that was originally requested
    // and the session survives a reload.
    await page.getByLabel("Password", { exact: true }).fill(account.password);
    const successfulLogin = page.waitForResponse(
      (response) =>
        response.url().includes("/api/auth/local/login") &&
        response.request().method() === "POST",
    );
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    expect((await successfulLogin).status()).toBe(200);
    await expect(page).toHaveURL(/\/usage$/);
    await expect(page.getByRole("heading", { name: "Model usage" })).toBeVisible();

    await page.reload();
    await expect(page.getByRole("heading", { name: "Model usage" })).toBeVisible();
    await expect(
      page.getByRole("button", { name: `Account menu for ${account.email}` }),
    ).toBeVisible();

    // Signing out again and retrying registration reports the duplicate account.
    await page.getByRole("button", { name: `Account menu for ${account.email}` }).click();
    const secondLogout = page.waitForResponse(
      (response) =>
        response.url().includes("/api/auth/local/logout") &&
        response.request().method() === "POST",
    );
    await page.getByRole("button", { name: "Sign out", exact: true }).click();
    await secondLogout;
    await page.getByRole("radio", { name: "Create account" }).click();
    await page.getByLabel("Full name").fill("Duplicate User");
    await page.getByLabel("Email address").fill(account.email);
    await page.getByLabel("Password", { exact: true }).fill(DEFAULT_PASSWORD);
    const duplicateRegister = page.waitForResponse(
      (response) =>
        response.url().includes("/api/auth/local/register") &&
        response.request().method() === "POST",
    );
    await page.getByRole("button", { name: "Create account", exact: true }).click();
    expect([400, 409]).toContain((await duplicateRegister).status());
    await expect(
      page.getByText("We couldn't create your account. Check the details and try again."),
    ).toBeVisible();
    await expect(page.getByRole("heading", { name: "Create your account" })).toBeVisible();
    await waitForPaint(page);

    await expectNoPageErrors(pageErrors);
  });
});
