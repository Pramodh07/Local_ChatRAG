import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  processJobs: vi.fn(),
  createSupabaseServiceClient: vi.fn(() => ({ tag: "service-client" })),
}));

vi.mock("@/modules/rag/document-service", () => ({
  createDocumentService: () => ({
    processJobs: mocks.processJobs,
  }),
}));

vi.mock("@/modules/shared/integrations/supabase-service-client", () => ({
  createSupabaseServiceClient: mocks.createSupabaseServiceClient,
}));

import { POST } from "@/app/api/internal/ingestion-worker/route";

const VALID_SECRET = "s".repeat(32);
const savedSecret = process.env.ATLAS_INGESTION_WORKER_SECRET;
const savedOpenAI = process.env.OPENAI_API_KEY;

function workerRequest(authorization?: string): Request {
  return new Request("http://localhost/api/internal/ingestion-worker", {
    method: "POST",
    headers: authorization ? { authorization } : undefined,
  });
}

describe("ingestion worker route", () => {
  beforeEach(() => {
    process.env.ATLAS_INGESTION_WORKER_SECRET = VALID_SECRET;
    process.env.OPENAI_API_KEY = "sk-test-key";
    mocks.processJobs.mockReset();
    mocks.processJobs.mockResolvedValue({ processed: 1, failed: 0 });
  });

  afterEach(() => {
    if (savedSecret === undefined) delete process.env.ATLAS_INGESTION_WORKER_SECRET;
    else process.env.ATLAS_INGESTION_WORKER_SECRET = savedSecret;
    if (savedOpenAI === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = savedOpenAI;
  });

  it("rejects missing or short worker secrets with 503", async () => {
    delete process.env.ATLAS_INGESTION_WORKER_SECRET;
    expect((await POST(workerRequest(`Bearer ${VALID_SECRET}`))).status).toBe(503);

    process.env.ATLAS_INGESTION_WORKER_SECRET = "short";
    expect((await POST(workerRequest("Bearer short"))).status).toBe(503);
    expect(mocks.processJobs).not.toHaveBeenCalled();
  });

  it("rejects missing, malformed, wrong-length, or invalid bearer tokens with 401", async () => {
    expect((await POST(workerRequest())).status).toBe(401);
    expect((await POST(workerRequest(`Basic ${VALID_SECRET}`))).status).toBe(401);
    expect((await POST(workerRequest("Bearer short"))).status).toBe(401);
    expect((await POST(workerRequest(`Bearer ${"x".repeat(32)}`))).status).toBe(401);
    expect(mocks.processJobs).not.toHaveBeenCalled();
  });

  it("checks auth before checking OPENAI_API_KEY", async () => {
    delete process.env.OPENAI_API_KEY;
    expect((await POST(workerRequest("Bearer wrong"))).status).toBe(401);
    expect((await POST(workerRequest(`Bearer ${VALID_SECRET}`))).status).toBe(503);
    expect(mocks.processJobs).not.toHaveBeenCalled();
  });

  it("processes one job when authorized and configured", async () => {
    const response = await POST(workerRequest(`Bearer ${VALID_SECRET}`));
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ processed: 1, failed: 0 });
    expect(mocks.processJobs).toHaveBeenCalledWith({
      supabase: { tag: "service-client" },
      limit: 1,
    });
  });
});
