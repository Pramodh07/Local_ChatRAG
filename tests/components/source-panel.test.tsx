// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { SourcePanel } from "@/modules/chat/components/source-panel";
import type { Citation } from "@/modules/chat/types";

const citations: Citation[] = [
  {
    id: 1,
    doc: "notes.pdf",
    excerpt: "An excerpt",
    score: 0.9,
  },
];

function stubViewport(initialWidth: number) {
  let width = initialWidth;
  const listeners = new Set<() => void>();
  vi.stubGlobal("matchMedia", (query: string): MediaQueryList => {
    const threshold = Number(query.match(/\d+/)?.[0] ?? 0);
    const mediaQuery = {
      get matches() {
        return width >= threshold;
      },
      media: query,
      onchange: null,
      addListener: (listener?: (() => void) | null) => {
        if (listener) listeners.add(listener);
      },
      removeListener: (listener?: (() => void) | null) => {
        if (listener) listeners.delete(listener);
      },
      addEventListener: (_type: string, listener?: (() => void) | null) => {
        if (listener) listeners.add(listener);
      },
      removeEventListener: (_type: string, listener?: (() => void) | null) => {
        if (listener) listeners.delete(listener);
      },
      dispatchEvent: () => true,
    };
    return mediaQuery as unknown as MediaQueryList;
  });
  return (nextWidth: number) => {
    width = nextWidth;
    act(() => {
      for (const listener of listeners) listener();
    });
  };
}

function SourcePanelHarness() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Open sources
      </button>
      {open && <SourcePanel citations={citations} onClose={() => setOpen(false)} />}
    </>
  );
}

describe("SourcePanel", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("renders as a modal overlay on mobile, closes with Escape, and returns focus", async () => {
    stubViewport(390);
    const user = userEvent.setup();
    render(<SourcePanelHarness />);

    const trigger = screen.getByRole("button", { name: "Open sources" });
    await user.click(trigger);

    const panel = screen.getByRole("dialog", { name: "Sources for the latest answer" });
    expect(panel).toHaveAttribute("aria-modal", "true");
    expect(panel).toHaveFocus();

    await user.keyboard("{Escape}");

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it("closes with the close button and returns focus to the trigger", async () => {
    stubViewport(390);
    const user = userEvent.setup();
    render(<SourcePanelHarness />);

    const trigger = screen.getByRole("button", { name: "Open sources" });
    await user.click(trigger);
    await user.click(screen.getByRole("button", { name: "Close sources" }));

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it("docks as a non-modal complementary panel from the 1024px desktop breakpoint", async () => {
    const setViewportWidth = stubViewport(390);
    const user = userEvent.setup();
    render(<SourcePanelHarness />);

    const trigger = screen.getByRole("button", { name: "Open sources" });
    await user.click(trigger);
    expect(screen.getByRole("dialog")).toHaveAttribute("aria-modal", "true");

    setViewportWidth(1024);

    const panel = screen.getByRole("complementary", {
      name: "Sources for the latest answer",
    });
    expect(panel).not.toHaveAttribute("aria-modal");
    expect(panel).toHaveClass("lg:static");
    expect(panel.className).not.toContain("xl:");
    expect(panel).not.toHaveFocus();
  });
});
