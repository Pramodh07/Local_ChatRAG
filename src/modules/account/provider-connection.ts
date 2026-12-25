import "server-only";

import type { ModelProvider } from "@/modules/account/types";
import { listOllamaModels } from "@/modules/account/local-model-runtime";
import { ServiceConfigurationError, UpstreamError } from "@/modules/shared/lib/errors";

const PROVIDER_CONNECTIONS = {
  openai: {
    environmentKey: "OPENAI_API_KEY",
    endpoint: "https://api.openai.com/v1/models",
    headers: (key: string): HeadersInit => ({ Authorization: `Bearer ${key}` }),
  },
  anthropic: {
    environmentKey: "ANTHROPIC_API_KEY",
    endpoint: "https://api.anthropic.com/v1/models",
    headers: (key: string): HeadersInit => ({
      "x-api-key": key,
      "anthropic-version": "2023-06-01",
    }),
  },
  google: {
    environmentKey: "GOOGLE_API_KEY",
    fallbackEnvironmentKey: "GEMINI_API_KEY",
    endpoint: "https://generativelanguage.googleapis.com/v1beta/models",
    headers: (key: string): HeadersInit => ({ "x-goog-api-key": key }),
  },
} as const;

function providerKey(provider: ModelProvider): string {
  if (provider === "ollama") return "";

  const connection = PROVIDER_CONNECTIONS[provider];
  const key =
    process.env[connection.environmentKey]?.trim() ||
    ("fallbackEnvironmentKey" in connection
      ? process.env[connection.fallbackEnvironmentKey]?.trim()
      : undefined);
  if (!key) {
    throw new ServiceConfigurationError("Configure this provider's API key in the server environment.");
  }
  return key;
}

export async function testProviderConnection(provider: ModelProvider): Promise<void> {
  if (provider === "ollama") {
    const models = await listOllamaModels();
    if (models.length === 0) throw new ServiceConfigurationError("No Ollama models are available.");
    return;
  }

  const key = providerKey(provider);
  const connection = PROVIDER_CONNECTIONS[provider];
  const endpoint = connection.endpoint;
  const headers = connection.headers(key);

  let response: Response;
  try {
    response = await fetch(endpoint, { headers, cache: "no-store", signal: AbortSignal.timeout(8000) });
  } catch {
    throw new UpstreamError("The provider could not be reached. Check your connection and try again.");
  }
  if (!response.ok) {
    throw new UpstreamError(
      response.status === 401 || response.status === 403
        ? "The provider rejected this API key. Check it and try again."
        : `The provider connection failed (HTTP ${response.status}).`,
    );
  }
}
