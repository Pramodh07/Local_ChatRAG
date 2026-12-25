import "server-only";

import type { ModelProvider } from "@/modules/account/types";
import { listOllamaModels } from "@/modules/account/local-model-runtime";
import {
  isRemoteModelProvider,
  providerHeaders,
  providerModelsEndpoint,
  resolveProviderApiKey,
} from "@/modules/account/provider-credentials";
import { ServiceConfigurationError, UpstreamError } from "@/modules/shared/lib/errors";

export async function testProviderConnection(provider: ModelProvider): Promise<void> {
  if (!isRemoteModelProvider(provider)) {
    const models = await listOllamaModels();
    if (models.length === 0) throw new ServiceConfigurationError("No Ollama models are available.");
    return;
  }

  const key = resolveProviderApiKey(provider);
  if (!key) {
    throw new ServiceConfigurationError("Configure this provider's API key in the server environment.");
  }
  const endpoint = providerModelsEndpoint(provider);
  const headers = providerHeaders(provider, key);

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
