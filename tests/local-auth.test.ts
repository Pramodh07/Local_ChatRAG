import { readFile, rm } from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  changeLocalPassword,
  createLocalAccount,
  getLocalAccount,
  parseLocalAuthPayload,
  revokeLocalSession,
  signInLocalAccount,
} from "@/modules/auth/local-auth";

const AUTH_STORE_PATH = path.join(process.cwd(), ".local-data", "auth-store.json");

function jsonRequest(body: unknown): Request {
  return new Request("http://localhost/api/auth/local/test", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("local-auth", () => {
  let originalStore: string | null = null;

  beforeEach(async () => {
    try {
      originalStore = await readFile(AUTH_STORE_PATH, "utf8");
    } catch {
      originalStore = null;
    }
    await rm(AUTH_STORE_PATH, { force: true });
  });

  afterEach(async () => {
    if (originalStore === null) {
      await rm(AUTH_STORE_PATH, { force: true });
    } else {
      const { writeFile } = await import("node:fs/promises");
      await writeFile(AUTH_STORE_PATH, originalStore, "utf8");
    }
  });

  it("validates register and login payload boundaries", async () => {
    await expect(
      parseLocalAuthPayload(
        jsonRequest({ email: "bad-email", password: "Str0ng!Password", displayName: "Ada" }),
        true,
      ),
    ).resolves.toBeNull();

    await expect(
      parseLocalAuthPayload(
        jsonRequest({ email: "ada@example.com", password: "weak", displayName: "Ada" }),
        true,
      ),
    ).resolves.toBeNull();

    await expect(
      parseLocalAuthPayload(
        jsonRequest({ email: "ada@example.com", password: "Str0ng!Password", displayName: "   " }),
        true,
      ),
    ).resolves.toBeNull();

    await expect(
      parseLocalAuthPayload(
        jsonRequest({ email: "ada@example.com", password: "x".repeat(129) }),
        false,
      ),
    ).resolves.toBeNull();

    await expect(
      parseLocalAuthPayload(
        jsonRequest({ email: "  ada@example.com ", password: "x".repeat(128) }),
        false,
      ),
    ).resolves.toEqual({ email: "ada@example.com", password: "x".repeat(128) });
  });

  it("stores only hashed passwords and session tokens and rejects case-insensitive duplicates", async () => {
    const created = await createLocalAccount("Ada@Example.com", "Ada Lovelace", "Str0ng!Pass1");
    expect(created).not.toBeNull();
    expect(created?.account.email).toBe("ada@example.com");

    const duplicate = await createLocalAccount("ada@example.com", "Other", "Str0ng!Pass2");
    expect(duplicate).toBeNull();

    const raw = await readFile(AUTH_STORE_PATH, "utf8");
    expect(raw).not.toContain("Str0ng!Pass1");
    expect(raw).not.toContain(created!.token);
  });

  it("rejects wrong passwords, unknown users, and oversized tokens", async () => {
    await createLocalAccount("ada@example.com", "Ada", "Str0ng!Pass1");

    await expect(signInLocalAccount("ada@example.com", "Wrong!Pass1")).resolves.toBeNull();
    await expect(signInLocalAccount("missing@example.com", "Str0ng!Pass1")).resolves.toBeNull();
    await expect(getLocalAccount("a".repeat(129))).resolves.toBeNull();
  });

  it("revokes all prior sessions when changing password and issues a new active session", async () => {
    const first = await createLocalAccount("ada@example.com", "Ada", "Str0ng!Pass1");
    const second = await signInLocalAccount("ada@example.com", "Str0ng!Pass1");
    expect(first && second).toBeTruthy();

    const changed = await changeLocalPassword(first!.token, "Str0ng!Pass1", "N3w!Pass2");
    expect(changed).not.toBeNull();

    await expect(getLocalAccount(first!.token)).resolves.toBeNull();
    await expect(getLocalAccount(second!.token)).resolves.toBeNull();
    await expect(getLocalAccount(changed!.token)).resolves.toEqual(changed!.account);
    await expect(signInLocalAccount("ada@example.com", "Str0ng!Pass1")).resolves.toBeNull();
    await expect(signInLocalAccount("ada@example.com", "N3w!Pass2")).resolves.not.toBeNull();
  });

  it("revokes only the target session on logout", async () => {
    const first = await createLocalAccount("ada@example.com", "Ada", "Str0ng!Pass1");
    const second = await signInLocalAccount("ada@example.com", "Str0ng!Pass1");

    await revokeLocalSession(first!.token);

    await expect(getLocalAccount(first!.token)).resolves.toBeNull();
    await expect(getLocalAccount(second!.token)).resolves.toEqual(second!.account);
  });
});
