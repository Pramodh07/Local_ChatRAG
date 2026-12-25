import { describe, expect, it } from "vitest";
import {
  classifyQueryTask,
  estimateModelCostUsd,
  routeModelForTask,
} from "@/modules/account/model-catalogue";

describe("model routing", () => {
  it("routes lightweight and classification tasks to economy models when available", () => {
    expect(routeModelForTask("openai", "gpt-6.2-sol", "lightweight")).toBe("gpt-6-luna");
    expect(routeModelForTask("openai", "gpt-6.2-sol", "classification")).toBe("gpt-6-luna");
    expect(routeModelForTask("anthropic", "claude-opus-5-5", "lightweight")).toBe("claude-haiku-5-5");
    expect(routeModelForTask("anthropic", "claude-sonnet-5-5", "classification")).toBe(
      "claude-haiku-5-5",
    );
  });

  it("preserves the preferred model for standard tasks or providers without an economy tier", () => {
    expect(routeModelForTask("openai", "gpt-6.2-sol", "standard")).toBe("gpt-6.2-sol");
    expect(routeModelForTask("google", "gemini-4-argon", "lightweight")).toBe("gemini-4-argon");
    expect(routeModelForTask("ollama", "llama-local", "lightweight")).toBe("llama-local");
  });

  it("classifies short lookups as lightweight and analytical or long prompts as standard", () => {
    expect(classifyQueryTask("What is the refund deadline?")).toBe("lightweight");
    expect(classifyQueryTask("  ")).toBe("lightweight");
    expect(classifyQueryTask("Compare Q1 and Q2 revenue.")).toBe("standard");
    expect(classifyQueryTask("Explain how caching works.")).toBe("standard");
    expect(classifyQueryTask("line 1\nline 2")).toBe("standard");
    expect(classifyQueryTask("a".repeat(161))).toBe("standard");
  });
});

describe("estimateModelCostUsd with prompt caching", () => {
  const preDec2026 = new Date("2026-11-01T00:00:00.000Z");

  it("matches baseline pricing when no cache usage is provided", () => {
    // claude-sonnet-5-5: $2 / 1M input, $10 / 1M output
    expect(estimateModelCostUsd("anthropic", "claude-sonnet-5-5", 1_000_000, 100_000, preDec2026)).toBe(3);
  });

  it("applies 0.1x rate to cacheReadInputTokens and 1.25x to cacheCreationInputTokens", () => {
    // claude-sonnet-5-5: input=$2/1M, output=$10/1M
    // 100k uncached = $0.20, 1M cache read = $0.20 (0.1x), 200k cache write = $0.50 (1.25x), 100k output = $1.00
    const cost = estimateModelCostUsd(
      "anthropic",
      "claude-sonnet-5-5",
      100_000,
      100_000,
      preDec2026,
      { cacheReadInputTokens: 1_000_000, cacheCreationInputTokens: 200_000 },
    );
    expect(cost).toBeCloseTo(1.9, 10);
  });

  it("returns 0 for Ollama and null for unknown models", () => {
    expect(estimateModelCostUsd("ollama", "llama-local", 500, 500, preDec2026)).toBe(0);
    expect(estimateModelCostUsd("openai", "nonexistent", 500, 500, preDec2026)).toBeNull();
  });
});
