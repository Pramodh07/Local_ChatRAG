import "server-only";

import type { ModelProvider } from "@/modules/account/types";

export type RemoteModelProvider = Exclude<ModelProvider, "ollama">;

type ProviderConfig = {
  environmentKeys: readonly string[];
  modelsEndpoint: string;
  headers: (apiKey: string) => HeadersInit;
};

/**
 * Single source of truth for server-side provider credentials, request
 * headers, and the model-listing endpoint. Provider keys are read from the
 * server environment only.
 */
const PROVIDER_CONFIG: Record<RemoteModelProvider, ProviderConfig> = {
  openai: {
    environmentKeys: ["OPENAI_API_KEY"],
    modelsEndpoint: "https://api.openai.com/v1/models",
    headers: (apiKey) => ({ Authorization: `Bearer ${apiKey}` }),
  },
  anthropic: {
    environmentKeys: ["ANTHROPIC_API_KEY"],
    modelsEndpoint: "https://api.anthropic.com/v1/models",
    headers: (apiKey) => ({
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
    }),
  },
  google: {
    environmentKeys: ["GOOGLE_API_KEY", "GEMINI_API_KEY"],
    modelsEndpoint: "https://generativelanguage.googleapis.com/v1beta/models",
    headers: (apiKey) => ({ "x-goog-api-key": apiKey }),
  },
};

export function isRemoteModelProvider(
  provider: ModelProvider,
): provider is RemoteModelProvider {
  return provider !== "ollama";
}

export function resolveProviderApiKey(
  provider: RemoteModelProvider,
): string | undefined {
  for (const environmentKey of PROVIDER_CONFIG[provider].environmentKeys) {
    const apiKey = process.env[environmentKey]?.trim();
    if (apiKey) return apiKey;
  }
  return undefined;
}

export function providerModelsEndpoint(provider: RemoteModelProvider): string {
  return PROVIDER_CONFIG[provider].modelsEndpoint;
}

export function providerHeaders(
  provider: RemoteModelProvider,
  apiKey: string,
): HeadersInit {
  return PROVIDER_CONFIG[provider].headers(apiKey);
}

export function ollamaBaseUrl(): string {
  const value =
    process.env.OLLAMA_BASE_URL?.trim() || "http://localhost:11434";
  const url = new URL(value);
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("OLLAMA_BASE_URL must use HTTP or HTTPS.");
  }
  if (url.username || url.password) {
    throw new Error("OLLAMA_BASE_URL must not include credentials.");
  }
  return url.toString().replace(/\/$/, "");
}
