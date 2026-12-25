import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  generateLocalModelAnswer,
  listLocalProviderModels,
} from "@/modules/account/local-model-runtime";

const savedEnv = { ...process.env };

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn());
  delete process.env.GOOGLE_API_KEY;
  delete process.env.GEMINI_API_KEY;
});

afterEach(() => {
  vi.unstubAllGlobals();
  for (const name of ["GOOGLE_API_KEY", "GEMINI_API_KEY"] as const) {
    const value = savedEnv[name];
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
});

describe("local model runtime Google configuration", () => {
  it("marks Google configured when GOOGLE_API_KEY is empty and GEMINI_API_KEY is set", async () => {
    process.env.GOOGLE_API_KEY = "";
    process.env.GEMINI_API_KEY = "gemini-key";
    vi.mocked(fetch).mockResolvedValue(
      new Response(JSON.stringify({ models: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    const providers = await listLocalProviderModels();
    const google = providers.find((provider) => provider.id === "google");

    expect(google).toMatchObject({ configured: true });
    expect(google?.message).toBeUndefined();
  });

  it("generates with GEMINI_API_KEY when GOOGLE_API_KEY is present but empty", async () => {
    process.env.GOOGLE_API_KEY = "";
    process.env.GEMINI_API_KEY = "gemini-key";
    vi.mocked(fetch).mockResolvedValue(
      new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: "Grounded answer" }] } }],
          usageMetadata: { promptTokenCount: 8, candidatesTokenCount: 3 },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const result = await generateLocalModelAnswer(
      "google",
      "gemini-4-argon",
      "hello",
      [],
      new AbortController().signal,
    );

    expect(result).toEqual({
      answer: "Grounded answer",
      inputTokens: 8,
      outputTokens: 3,
    });
    const [url, init] = vi.mocked(fetch).mock.calls[0] as [string, RequestInit];
    expect(url).toContain("gemini-4-argon:generateContent");
    expect(init.headers).toMatchObject({ "x-goog-api-key": "gemini-key" });
  });

  it("treats Google as unconfigured when both key variables are empty", async () => {
    process.env.GOOGLE_API_KEY = "";
    process.env.GEMINI_API_KEY = "";
    vi.mocked(fetch).mockResolvedValue(
      new Response(JSON.stringify({ models: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    const providers = await listLocalProviderModels();
    const google = providers.find((provider) => provider.id === "google");

    expect(google).toMatchObject({
      configured: false,
      message: "Set GOOGLE_API_KEY or GEMINI_API_KEY in .env.local to use Gemini.",
    });
  });
});
