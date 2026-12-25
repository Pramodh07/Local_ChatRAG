import { expect, test } from "@playwright/test";
import {
  chatAndWait,
  configureOllamaModel,
  createAccount,
  expectNoPageErrors,
  trackPageErrors,
} from "./helpers";

test.describe("Atlas mobile layout", () => {
  test.use({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });

  test("keeps navigation behind a toggle and fits streamed chat", async ({ page }) => {
    const pageErrors = trackPageErrors(page);
    const account = await createAccount(page, { name: "Mobile User" });

    // The sidebar starts closed on small viewports and opens as an overlay.
    await expect(page.getByRole("button", { name: "Open sidebar" })).toBeVisible();
    await expect(page.getByRole("button", { name: "New chat" })).toHaveCount(0);

    await page.getByRole("button", { name: "Open sidebar" }).click();
    await expect(page.getByRole("button", { name: "New chat" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Close sidebar" })).toBeVisible();
    await page.getByRole("button", { name: "Close sidebar" }).click();
    await expect(page.getByRole("button", { name: "Open sidebar" })).toBeVisible();
    await expect(page.getByRole("button", { name: "New chat" })).toHaveCount(0);

    await configureOllamaModel(page, account.email);

    await expect(page.getByRole("textbox", { name: "Message Atlas" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Send message" })).toBeVisible();
    await chatAndWait(page, "What can Atlas do?", "Atlas turns documents into");

    const hasHorizontalOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(hasHorizontalOverflow).toBe(false);
    await expect(page.getByRole("button", { name: "Switch to dark theme" })).toBeVisible();

    // The completed conversation is reachable from the mobile sidebar overlay.
    await page.getByRole("button", { name: "Open sidebar" }).click();
    await expect(
      page.getByRole("navigation", { name: "Conversations" }).getByRole("button", {
        name: /What can Atlas do\?/,
      }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Close sidebar" }).click();

    await expectNoPageErrors(pageErrors);
  });
});
