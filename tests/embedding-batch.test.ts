import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ getOpenAI: vi.fn() }));
vi.mock("@/modules/shared/integrations/openai", () => ({ getOpenAI: mocks.getOpenAI }));

import {
  buildEmbeddingBatchJsonl,
  parseEmbeddingBatchOutput,
  submitEmbeddingBatch,
} from "@/modules/rag/embedding-batch";

describe("OpenAI embedding Batch API helpers", () => {
  it("builds deterministic JSONL targeting /v1/embeddings", () => {
    const lines = buildEmbeddingBatchJsonl(["alpha", "beta"], "text-embedding-3-small")
      .split("\n")
      .map((line) => JSON.parse(line) as Record<string, unknown>);

    expect(lines).toEqual([
      {
        custom_id: "chunk-0",
        method: "POST",
        url: "/v1/embeddings",
        body: { model: "text-embedding-3-small", input: "alpha" },
      },
      {
        custom_id: "chunk-1",
        method: "POST",
        url: "/v1/embeddings",
        body: { model: "text-embedding-3-small", input: "beta" },
      },
    ]);
  });

  it("reorders batch output JSONL back into exact input order", () => {
    const output = [
      JSON.stringify({
        custom_id: "chunk-1",
        response: { status_code: 200, body: { data: [{ embedding: [0.3, 0.4] }] } },
      }),
      JSON.stringify({
        custom_id: "chunk-0",
        response: { status_code: 200, body: { data: [{ embedding: [0.1, 0.2] }] } },
      }),
    ].join("\n");

    expect(parseEmbeddingBatchOutput(output, 2)).toEqual([
      [0.1, 0.2],
      [0.3, 0.4],
    ]);
  });

  it("rejects failed items, out-of-range ids, and incomplete batch outputs", () => {
    expect(() =>
      parseEmbeddingBatchOutput(JSON.stringify({ custom_id: "chunk-0", error: { message: "boom" } }), 1),
    ).toThrow(/failed/);

    expect(() =>
      parseEmbeddingBatchOutput(
        JSON.stringify({
          custom_id: "chunk-5",
          response: { status_code: 200, body: { data: [{ embedding: [0.1] }] } },
        }),
        1,
      ),
    ).toThrow(/out of range/);

    expect(() =>
      parseEmbeddingBatchOutput(
        JSON.stringify({
          custom_id: "chunk-0",
          response: { status_code: 200, body: { data: [{ embedding: [0.1] }] } },
        }),
        2,
      ),
    ).toThrow(/incomplete/);
  });

  it("submits JSONL file with purpose batch and 24h window", async () => {
    const createFile = vi.fn().mockResolvedValue({ id: "file-123" });
    const createBatch = vi.fn().mockResolvedValue({ id: "batch-456" });
    mocks.getOpenAI.mockReturnValue({
      files: { create: createFile },
      batches: { create: createBatch },
    });

    await expect(submitEmbeddingBatch(["one", "two"])).resolves.toEqual({
      batchId: "batch-456",
      fileId: "file-123",
      requestCount: 2,
    });
    expect(createFile).toHaveBeenCalledWith(
      expect.objectContaining({ purpose: "batch" }),
    );
    expect(createBatch).toHaveBeenCalledWith({
      input_file_id: "file-123",
      endpoint: "/v1/embeddings",
      completion_window: "24h",
    });

    await expect(submitEmbeddingBatch([])).rejects.toThrow(/empty/);
  });
});
