import "server-only";

import OpenAI from "openai";
import { ServiceConfigurationError } from "@/modules/shared/lib/errors";

let openAIClient: OpenAI | undefined;

export function getOpenAI(): OpenAI {
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) {
    throw new ServiceConfigurationError(
      "Add an OpenAI API key in Settings or set OPENAI_API_KEY in your web/.env.local file.",
    );
  }

  openAIClient ??= new OpenAI({ apiKey });
  return openAIClient;
}

export async function createEmbedding(
  text: string,
  signal?: AbortSignal,
): Promise<number[]> {
  const response = await getOpenAI().embeddings.create({
    model: "text-embedding-3-small",
    input: text,
  }, { signal });
  return response.data[0].embedding;
}
