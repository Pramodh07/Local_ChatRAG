import { defineConfig } from "@playwright/test";

const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3000";

/**
 * End-to-end tests run against a live Atlas server in local mode.
 *
 * Start Atlas first (`docker compose up -d` or `pnpm dev`), then run
 * `pnpm test:e2e`. Playwright starts `e2e/mock-ollama-server.mjs` on
 * http://127.0.0.1:11434 if nothing is already listening there, so chat
 * streaming is deterministic without a real model or provider API key.
 */
export default defineConfig({
  testDir: "./e2e",
  testMatch: "**/*.spec.ts",
  globalSetup: "./e2e/global-setup.ts",
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  expect: {
    timeout: 10_000,
  },
  reporter: [
    ["list"],
    ["html", { outputFolder: "playwright-report", open: "never" }],
  ],
  use: {
    baseURL,
    viewport: { width: 1440, height: 900 },
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "retain-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: { browserName: "chromium" },
    },
  ],
  webServer: {
    command: "node e2e/mock-ollama-server.mjs",
    url: "http://127.0.0.1:11434/",
    reuseExistingServer: true,
    timeout: 15_000,
  },
});
