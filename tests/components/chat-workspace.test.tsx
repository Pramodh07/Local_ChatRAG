// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ChatWorkspace } from "@/modules/chat/chat-workspace";

vi.mock("next/navigation", () => ({
  usePathname: () => "/",
  useRouter: () => ({ refresh: vi.fn() }),
}));

const originalInnerWidth = window.innerWidth;

function configureViewport(width: number) {
  Object.defineProperty(window, "innerWidth", { configurable: true, value: width });
  vi.stubGlobal("matchMedia", (query: string): MediaQueryList => ({
    matches: width >= Number(query.match(/\d+/)?.[0] ?? 0),
    media: query,
    onchange: null,
    addListener: () => undefined,
    removeListener: () => undefined,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    dispatchEvent: () => true,
  }));
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ conversations: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    ),
  );
}

describe("chat workspace layout", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    Object.defineProperty(window, "innerWidth", {
      configurable: true,
      value: originalInnerWidth,
    });
  });

  it("keeps conversation history visible from the desktop Worktable breakpoint", async () => {
    configureViewport(1024);
    render(
      <ChatWorkspace
        account={{ id: "account-1", email: "atlas@example.com", displayName: "Atlas User" }}
        authProvider="supabase"
      />,
    );

    expect(await screen.findByRole("navigation", { name: "Conversations" })).toBeInTheDocument();
  });

  it("starts with history collapsed on mobile and opens it on request", async () => {
    configureViewport(390);
    render(
      <ChatWorkspace
        account={{ id: "account-1", email: "atlas@example.com", displayName: "Atlas User" }}
        authProvider="supabase"
      />,
    );

    expect(screen.queryByRole("navigation", { name: "Conversations" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Open sidebar" }));
    expect(await screen.findByRole("navigation", { name: "Conversations" })).toBeInTheDocument();
  });
});
