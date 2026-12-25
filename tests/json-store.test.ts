import { randomUUID } from "node:crypto";
import { readFile, rm } from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createJsonStore } from "@/modules/shared/lib/json-store";
import { isRecord } from "@/modules/shared/lib/guards";

type CounterStore = {
  version: 1;
  values: string[];
};

function isCounterStore(value: unknown): value is CounterStore {
  return (
    isRecord(value) &&
    value.version === 1 &&
    Array.isArray(value.values) &&
    value.values.every((entry) => typeof entry === "string")
  );
}

function jsonStore(fileName: string) {
  return createJsonStore<CounterStore>({
    fileName,
    createEmpty: () => ({ version: 1, values: [] }),
    validate: isCounterStore,
    invalidJsonMessage: "Invalid JSON.",
    unsupportedFormatMessage: "Unsupported format.",
    backend: "json",
  });
}

describe("JSON-backed stores", () => {
  const createdFiles: string[] = [];

  function uniqueFileName(): string {
    const fileName = `test-json-store-${process.pid}-${randomUUID()}.json`;
    createdFiles.push(fileName);
    return fileName;
  }

  afterEach(async () => {
    await Promise.all(
      createdFiles
        .splice(0)
        .map((fileName) =>
          rm(path.join(process.cwd(), ".local-data", fileName), { force: true }),
        ),
    );
  });

  it("shows writes from another module instance immediately", async () => {
    const fileName = uniqueFileName();
    const writer = jsonStore(fileName);
    const reader = jsonStore(fileName);

    // Both instances read before either writes, matching a page render that
    // happens before an API route handles a sign-up request.
    await expect(reader.read()).resolves.toEqual({ version: 1, values: [] });
    await writer.mutate((store) => {
      store.values.push("registered");
      return { result: undefined, changed: true };
    });

    await expect(reader.read()).resolves.toEqual({ version: 1, values: ["registered"] });

    await reader.mutate((store) => {
      store.values.push("updated");
      return { result: undefined, changed: true };
    });

    await expect(writer.read()).resolves.toEqual({
      version: 1,
      values: ["registered", "updated"],
    });
  });

  it("serialises concurrent mutations from separate module instances", async () => {
    const fileName = uniqueFileName();
    const first = jsonStore(fileName);
    const second = jsonStore(fileName);

    await Promise.all([
      first.mutate(async (store) => {
        await Promise.resolve();
        store.values.push("first");
        return { result: undefined, changed: true };
      }),
      second.mutate(async (store) => {
        await Promise.resolve();
        store.values.push("second");
        return { result: undefined, changed: true };
      }),
    ]);

    const stored = JSON.parse(
      await readFile(path.join(process.cwd(), ".local-data", fileName), "utf8"),
    ) as CounterStore;
    expect([...stored.values].sort()).toEqual(["first", "second"]);
  });

  it("does not return a stale write after another instance replaces the file", async () => {
    const fileName = uniqueFileName();
    const reader = jsonStore(fileName);

    await reader.mutate((store) => {
      store.values.push("one");
      return { result: undefined, changed: true };
    });
    await reader.read();

    const writer = jsonStore(fileName);
    await writer.mutate((store) => {
      store.values.splice(0, store.values.length, "replaced");
      return { result: undefined, changed: true };
    });

    await expect(reader.read()).resolves.toEqual({ version: 1, values: ["replaced"] });
  });
});
