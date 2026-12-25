import { request } from "@playwright/test";

type HealthPayload = {
  status?: unknown;
  authProvider?: unknown;
  databaseProvider?: unknown;
};

export default async function globalSetup(): Promise<void> {
  const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3000";
  const api = await request.newContext({ baseURL });

  try {
    const response = await api.get("/api/health", { timeout: 10_000 });
    if (!response.ok()) {
      throw new Error(`/api/health returned HTTP ${response.status()}`);
    }
    const payload = (await response.json()) as HealthPayload;
    if (payload.status !== "ok") {
      throw new Error(`/api/health returned an unexpected status: ${String(payload.status)}`);
    }
    if (payload.authProvider !== "local" || payload.databaseProvider !== "local") {
      throw new Error(
        `Playwright expects local/local mode, got authProvider=${String(payload.authProvider)} ` +
          `databaseProvider=${String(payload.databaseProvider)}.`,
      );
    }
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(
      `Atlas is not ready at ${baseURL} in local/local mode (${detail}). ` +
        'Start it with "docker compose up -d" or "pnpm dev", with AUTH_PROVIDER=local and ' +
        "DATABASE_PROVIDER=local in .env.local, then run pnpm test:e2e again.",
    );
  } finally {
    await api.dispose();
  }
}
