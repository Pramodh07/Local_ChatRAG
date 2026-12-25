import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  ollamaBaseUrl,
  providerHeaders,
  providerModelsEndpoint,
  resolveProviderApiKey,
} from "@/modules/account/provider-credentials";

const savedEnv = { ...process.env };

beforeEach(() => {
  delete process.env.OPENAI_API_KEY;
  delete process.env.ANTHROPIC_API_KEY;
  delete process.env.GOOGLE_API_KEY;
  delete process.env.GEMINI_API_KEY;
  delete process.env.OLLAMA_BASE_URL;
});

afterEach(() => {
  for (const name of [
    "OPENAI_API_KEY",
    "ANTHROPIC_API_KEY",
    "GOOGLE_API_KEY",
    "GEMINI_API_KEY",
    "OLLAMA_BASE_URL",
  ] as const) {
    const value = savedEnv[name];
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
});

describe("server provider credentials", () => {
  it("uses GEMINI_API_KEY when GOOGLE_API_KEY is present but empty", () => {
    process.env.GOOGLE_API_KEY = "";
    process.env.GEMINI_API_KEY = "gemini-key";

    expect(resolveProviderApiKey("google")).toBe("gemini-key");
  });

  it("prefers a non-empty GOOGLE_API_KEY and trims surrounding whitespace", () => {
    process.env.GOOGLE_API_KEY = "  google-key  ";
    process.env.GEMINI_API_KEY = "gemini-key";

    expect(resolveProviderApiKey("google")).toBe("google-key");
  });

  it("treats whitespace-only keys as unconfigured and falls back", () => {
    process.env.GOOGLE_API_KEY = "   ";
    process.env.GEMINI_API_KEY = " gemini-key ";

    expect(resolveProviderApiKey("google")).toBe("gemini-key");
  });

  it("returns undefined when no provider key is configured", () => {
    process.env.GOOGLE_API_KEY = "";
    process.env.GEMINI_API_KEY = "   ";

    expect(resolveProviderApiKey("google")).toBeUndefined();
    expect(resolveProviderApiKey("openai")).toBeUndefined();
    expect(resolveProviderApiKey("anthropic")).toBeUndefined();
  });

  it("exposes provider model-list endpoints and request headers", () => {
    expect(providerModelsEndpoint("openai")).toBe("https://api.openai.com/v1/models");
    expect(providerModelsEndpoint("anthropic")).toBe("https://api.anthropic.com/v1/models");
    expect(providerModelsEndpoint("google")).toBe(
      "https://generativelanguage.googleapis.com/v1beta/models",
    );
    expect(providerHeaders("openai", "key")).toEqual({ Authorization: "Bearer key" });
    expect(providerHeaders("anthropic", "key")).toEqual({
      "x-api-key": "key",
      "anthropic-version": "2023-06-01",
    });
    expect(providerHeaders("google", "key")).toEqual({ "x-goog-api-key": "key" });
  });

  it("normalizes the Ollama base URL and rejects unsafe values", () => {
    expect(ollamaBaseUrl()).toBe("http://localhost:11434");
    process.env.OLLAMA_BASE_URL = "http://127.0.0.1:11434/";
    expect(ollamaBaseUrl()).toBe("http://127.0.0.1:11434");
    process.env.OLLAMA_BASE_URL = "ftp://127.0.0.1:11434";
    expect(() => ollamaBaseUrl()).toThrow(/HTTP or HTTPS/);
    process.env.OLLAMA_BASE_URL = "http://user:pass@127.0.0.1:11434";
    expect(() => ollamaBaseUrl()).toThrow(/credentials/);
  });
});
