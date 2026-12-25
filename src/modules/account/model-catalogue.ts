import "server-only";

import type { ModelProvider } from "@/modules/account/types";

export { MODEL_CATALOGUE, PROVIDER_NAMES } from "@/modules/account/model-options";
import { MODEL_CATALOGUE } from "@/modules/account/model-options";

export function isCatalogueModel(provider: ModelProvider, model: string): boolean {
  if (provider === "ollama") return model.length > 0 && model.length <= 200;
  return MODEL_CATALOGUE[provider].some((option) => option.id === model);
}

export function getModelPricing(
  provider: ModelProvider,
  model: string,
  date = new Date(),
): { inputUsdPerMillion: number; outputUsdPerMillion: number } | null {
  if (provider === "ollama") return { inputUsdPerMillion: 0, outputUsdPerMillion: 0 };
  const option = MODEL_CATALOGUE[provider].find((item) => item.id === model);
  if (!option) return null;
  if (option.inputUsdPerMillion === null || option.outputUsdPerMillion === null) return null;

  if (provider === "google" && date >= new Date("2026-12-01T00:00:00.000Z")) {
    return { inputUsdPerMillion: 4, outputUsdPerMillion: 20 };
  }
  return {
    inputUsdPerMillion: option.inputUsdPerMillion,
    outputUsdPerMillion: option.outputUsdPerMillion,
  };
}

export type ModelTask = "lightweight" | "classification" | "standard";

export type TokenCacheUsage = {
  cacheReadInputTokens?: number;
  cacheCreationInputTokens?: number;
};

/** Economy tier models already defined in MODEL_CATALOGUE (up to 20x cheaper). */
export const LIGHTWEIGHT_MODELS: Partial<Record<ModelProvider, string>> = {
  openai: "gpt-6-luna",
  anthropic: "claude-haiku-5-5",
};

/**
 * Zero-cost heuristic router that avoids paying an extra LLM call to classify queries.
 * Keeps `standard` for analytical/multi-part/long prompts and routes short lookups to economy models.
 */
export function classifyQueryTask(query: string): ModelTask {
  const normalized = query.trim();
  if (!normalized) return "lightweight";
  if (
    normalized.length <= 160 &&
    !normalized.includes("\n") &&
    !/\b(analy[sz]e|compare|contrast|debug|design|explain|implement|refactor|summarize|why|how does)\b/i.test(
      normalized,
    )
  ) {
    return "lightweight";
  }
  return "standard";
}

export function routeModelForTask(
  provider: ModelProvider,
  preferredModel: string,
  task: ModelTask,
): string {
  if (task === "standard") return preferredModel;
  return LIGHTWEIGHT_MODELS[provider] ?? preferredModel;
}

export function estimateModelCostUsd(
  provider: ModelProvider,
  model: string,
  inputTokens: number,
  outputTokens: number,
  date = new Date(),
  cache?: TokenCacheUsage,
): number | null {
  const pricing = getModelPricing(provider, model, date);
  if (!pricing) return null;
  const cacheReadTokens = cache?.cacheReadInputTokens ?? 0;
  const cacheCreationTokens = cache?.cacheCreationInputTokens ?? 0;
  return (
    (inputTokens * pricing.inputUsdPerMillion +
      cacheReadTokens * pricing.inputUsdPerMillion * 0.1 +
      cacheCreationTokens * pricing.inputUsdPerMillion * 1.25 +
      outputTokens * pricing.outputUsdPerMillion) /
    1_000_000
  );
}
