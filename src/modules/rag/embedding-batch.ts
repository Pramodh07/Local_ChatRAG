import "server-only";

import { EMBEDDING_MODEL } from "@/modules/rag/ingestion-types";
import { getOpenAI } from "@/modules/shared/integrations/openai";

export type EmbeddingBatchClient = {
  create(inputs: string[]): Promise<number[][]>;
};

export function createOpenAIEmbeddingBatchClient(): EmbeddingBatchClient {
  return {
    async create(inputs) {
      const response = await getOpenAI().embeddings.create({
        model: EMBEDDING_MODEL,
        input: inputs,
      });
      return response.data.map((item) => item.embedding);
    },
  };
}

/**
 * Embeds chunks in bounded concurrent batches and verifies that the provider
 * returned exactly one vector per input. An incomplete batch fails the attempt,
 * which is retried by the queue instead of producing a half-embedded document.
 */
export async function embedTexts(
  client: EmbeddingBatchClient,
  texts: string[],
  options: { batchSize?: number; concurrency?: number } = {},
): Promise<number[][]> {
  const batchSize = Math.max(1, options.batchSize ?? 32);
  const concurrency = Math.max(1, options.concurrency ?? 3);
  const starts = Array.from(
    { length: Math.ceil(texts.length / batchSize) },
    (_, index) => index * batchSize,
  );
  const vectors: number[][] = [];

  for (let start = 0; start < starts.length; start += concurrency) {
    const results = await Promise.all(
      starts.slice(start, start + concurrency).map(async (batchStart) => {
        const batch = texts.slice(batchStart, batchStart + batchSize);
        const batchVectors = await client.create(batch);
        if (batchVectors.length !== batch.length) {
          throw new Error("The embedding provider returned an incomplete batch.");
        }
        return batchVectors;
      }),
    );
    vectors.push(...results.flat());
  }

  return vectors;
}

const EMBEDDING_BATCH_CUSTOM_ID_PREFIX = "chunk-";

/**
 * Builds JSONL for OpenAI's asynchronous Batch API (`/v1/embeddings`), which
 * discounts embedding token cost by 50% for non-urgent ingestion jobs.
 */
export function buildEmbeddingBatchJsonl(inputs: string[], model = EMBEDDING_MODEL): string {
  return inputs
    .map((input, index) =>
      JSON.stringify({
        custom_id: `${EMBEDDING_BATCH_CUSTOM_ID_PREFIX}${index}`,
        method: "POST",
        url: "/v1/embeddings",
        body: { model, input },
      }),
    )
    .join("\n");
}

/**
 * Parses OpenAI Batch API output JSONL back into input-ordered vectors.
 * Fails if any item errored or the output count does not match `expectedCount`.
 */
export function parseEmbeddingBatchOutput(jsonl: string, expectedCount: number): number[][] {
  const ordered = new Array<number[] | undefined>(expectedCount);
  const lines = jsonl.split("\n").filter((line) => line.trim());
  for (const line of lines) {
    const record = JSON.parse(line) as {
      custom_id?: unknown;
      error?: unknown;
      response?: { status_code?: unknown; body?: { data?: Array<{ embedding?: unknown }> } };
    };
    if (record.error) {
      throw new Error("An embedding batch item failed.");
    }
    if (
      typeof record.custom_id !== "string" ||
      !record.custom_id.startsWith(EMBEDDING_BATCH_CUSTOM_ID_PREFIX)
    ) {
      throw new Error("Invalid embedding batch custom_id.");
    }
    const index = Number(record.custom_id.slice(EMBEDDING_BATCH_CUSTOM_ID_PREFIX.length));
    if (!Number.isSafeInteger(index) || index < 0 || index >= expectedCount) {
      throw new Error("Embedding batch index is out of range.");
    }
    const embedding = record.response?.body?.data?.[0]?.embedding;
    if (
      record.response?.status_code !== 200 ||
      !Array.isArray(embedding) ||
      !embedding.every((value) => typeof value === "number")
    ) {
      throw new Error("Embedding batch response is missing a valid vector.");
    }
    ordered[index] = embedding;
  }

  if (ordered.some((vector) => vector === undefined)) {
    throw new Error("The embedding batch output is incomplete.");
  }
  return ordered as number[][];
}

export async function submitEmbeddingBatch(
  inputs: string[],
  model = EMBEDDING_MODEL,
): Promise<{ batchId: string; fileId: string; requestCount: number }> {
  if (inputs.length === 0) {
    throw new Error("Cannot submit an empty embedding batch.");
  }
  const openai = getOpenAI();
  const jsonl = buildEmbeddingBatchJsonl(inputs, model);
  const file = await openai.files.create({
    file: new File([jsonl], "embeddings-batch.jsonl", { type: "application/jsonl" }),
    purpose: "batch",
  });
  const batch = await openai.batches.create({
    input_file_id: file.id,
    endpoint: "/v1/embeddings",
    completion_window: "24h",
  });
  return { batchId: batch.id, fileId: file.id, requestCount: inputs.length };
}
