import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ServiceConfigurationError, UpstreamError } from "@/modules/shared/lib/errors";
import { testProviderConnection } from "@/modules/account/provider-connection";

const savedEnv = { ...process.env };

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn());
  delete process.env.OPENAI_API_KEY;
  delete process.env.ANTHROPIC_API_KEY;
  delete process.env.GOOGLE_API_KEY;
  delete process.env.GEMINI_API_KEY;
  delete process.env.OLLAMA_BASE_URL;
});

afterEach(() => {
  vi.unstubAllGlobals();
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

describe("testProviderConnection", () => {
  it("uses GEMINI_API_KEY when GOOGLE_API_KEY is empty and sends Google headers", async () => {
    process.env.GOOGLE_API_KEY = "";
    process.env.GEMINI_API_KEY = "gemini-key";
    vi.mocked(fetch).mockResolvedValue(new Response(null, { status: 200 }));

    await expect(testProviderConnection("google")).resolves.toBeUndefined();

    const [url, init] = vi.mocked(fetch).mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://generativelanguage.googleapis.com/v1beta/models");
    expect(init).toMatchObject({
      headers: { "x-goog-api-key": "gemini-key" },
      cache: "no-store",
    });
  });

  it("rejects a missing provider key before making a request", async () => {
    process.env.GOOGLE_API_KEY = "";
    process.env.GEMINI_API_KEY = "   ";

    await expect(testProviderConnection("google")).rejects.toBeInstanceOf(
      ServiceConfigurationError,
    );
    expect(fetch).not.toHaveBeenCalled();
  });

  it("reports rejected keys and other provider HTTP failures as upstream errors", async () => {
    process.env.OPENAI_API_KEY = "openai-key";
    vi.mocked(fetch).mockResolvedValueOnce(new Response(null, { status: 401 }));
    await expect(testProviderConnection("openai")).rejects.toThrow(
      "The provider rejected this API key. Check it and try again.",
    );

    vi.mocked(fetch).mockResolvedValueOnce(new Response(null, { status: 503 }));
    await expect(testProviderConnection("openai")).rejects.toBeInstanceOf(UpstreamError);
  });

  it("checks Ollama through its model listing without an API key", async () => {
    process.env.OLLAMA_BASE_URL = "http://ollama.test:11434/";
    vi.mocked(fetch).mockResolvedValue(
      new Response(JSON.stringify({ models: [{ name: "llama-local" }] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    await expect(testProviderConnection("ollama")).resolves.toBeUndefined();
    expect(fetch).toHaveBeenCalledWith(
      "http://ollama.test:11434/api/tags",
      expect.objectContaining({ cache: "no-store" }),
    );
  });

  it("rejects Ollama when no local models are installed", async () => {
    vi.mocked(fetch).mockResolvedValue(
      new Response(JSON.stringify({ models: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    await expect(testProviderConnection("ollama")).rejects.toBeInstanceOf(
      ServiceConfigurationError,
    );
  });
});
