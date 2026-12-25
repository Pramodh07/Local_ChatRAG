import "server-only";

import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import type { PGlite } from "@electric-sql/pglite";
import { getDatabaseProvider } from "@/modules/shared/config/providers";

const STORE_DIRECTORY = path.join(process.cwd(), ".local-data");
const STORE_QUEUES_KEY = Symbol.for("atlas.json-store.queues");

type QueueRegistry = Map<string, Promise<void>>;

function storeQueues(): QueueRegistry {
  const holder = globalThis as typeof globalThis & { [STORE_QUEUES_KEY]?: QueueRegistry };
  holder[STORE_QUEUES_KEY] ??= new Map();
  return holder[STORE_QUEUES_KEY];
}

export type StoreMutation<T> = {
  result: T;
  changed: boolean;
};

type JsonStoreOptions<T> = {
  fileName: string;
  createEmpty: () => T;
  validate: (value: unknown) => value is T;
  invalidJsonMessage: string;
  unsupportedFormatMessage: string;
  /**
   * Overrides provider selection. Tests use this to exercise the embedded
   * PostgreSQL backend with an in-memory database.
   */
  backend?: "auto" | "json" | "postgres";
  database?: () => Promise<PGlite>;
};

export function createJsonStore<T>({
  fileName,
  createEmpty,
  validate,
  invalidJsonMessage,
  unsupportedFormatMessage,
  backend = "auto",
  database,
}: JsonStoreOptions<T>) {
  // Every module instance (route handlers, server components, and other server
  // bundles) reads the JSON file from disk instead of holding a private copy.
  // A bundle-local cache goes stale as soon as a different bundle writes to the
  // same file, which broke local-mode sign-up followed by a page refresh.
  // Mutations are serialised through a process-wide queue per file.
  function queues(): QueueRegistry {
    return storeQueues();
  }

  const storePath = path.join(STORE_DIRECTORY, fileName);

  function usesPostgres(): boolean {
    if (backend === "json") return false;
    if (backend === "postgres") return true;
    return getDatabaseProvider() === "postgres";
  }

  async function postgresDatabase(): Promise<PGlite> {
    if (database) return database();
    const { getLocalDatabase } = await import(
      "@/modules/shared/integrations/pglite-runtime"
    );
    return getLocalDatabase();
  }

  async function readJson(): Promise<T> {
    let contents: string;
    try {
      contents = await readFile(storePath, "utf8");
    } catch (error) {
      if (error instanceof Error && "code" in error && error.code === "ENOENT") {
        return createEmpty();
      }
      throw error;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(contents);
    } catch (error) {
      throw new Error(invalidJsonMessage, { cause: error });
    }
    if (!validate(parsed)) throw new Error(unsupportedFormatMessage);
    return parsed;
  }

  async function writeJson(store: T): Promise<void> {
    await mkdir(STORE_DIRECTORY, { recursive: true, mode: 0o700 });
    const temporaryPath = `${storePath}.${process.pid}.${randomUUID()}.tmp`;
    await writeFile(temporaryPath, JSON.stringify(store, null, 2), {
      encoding: "utf8",
      flag: "wx",
      mode: 0o600,
    });
    await rename(temporaryPath, storePath);
  }

  async function readPostgres(): Promise<T> {
    const db = await postgresDatabase();
    const { rows } = await db.query<{ content: unknown }>(
      "select content from local.json_stores where name = $1",
      [fileName],
    );
    if (rows.length === 0) return createEmpty();
    if (!validate(rows[0].content)) throw new Error(unsupportedFormatMessage);
    return rows[0].content;
  }

  async function mutatePostgres<R>(
    mutation: (store: T) => StoreMutation<R> | Promise<StoreMutation<R>>,
  ): Promise<R> {
    const db = await postgresDatabase();
    return db.transaction(async (tx) => {
      await tx.query(
        `insert into local.json_stores (name, content)
         values ($1, $2::jsonb)
         on conflict (name) do nothing`,
        [fileName, JSON.stringify(createEmpty())],
      );

      const { rows } = await tx.query<{ content: unknown }>(
        "select content from local.json_stores where name = $1 for update",
        [fileName],
      );
      if (rows.length === 0 || !validate(rows[0].content)) {
        throw new Error(unsupportedFormatMessage);
      }

      const store = rows[0].content;
      const { result, changed } = await mutation(store);
      if (changed) {
        await tx.query(
          `update local.json_stores
           set content = $2::jsonb, updated_at = now()
           where name = $1`,
          [fileName, JSON.stringify(store)],
        );
      }
      return result;
    });
  }

  async function read(): Promise<T> {
    return usesPostgres() ? readPostgres() : readJson();
  }

  async function mutate<R>(
    mutation: (store: T) => StoreMutation<R> | Promise<StoreMutation<R>>,
  ): Promise<R> {
    if (usesPostgres()) return mutatePostgres(mutation);

    const registry = queues();
    const previous = registry.get(storePath) ?? Promise.resolve();
    const operation = previous.then(async () => {
      const store = await readJson();
      const { result, changed } = await mutation(store);
      if (changed) await writeJson(store);
      return result;
    });
    const settled = operation.then(
      () => undefined,
      () => undefined,
    );
    registry.set(storePath, settled);
    void settled.then(() => {
      if (registry.get(storePath) === settled) registry.delete(storePath);
    });
    return operation;
  }

  return { read, mutate };
}
