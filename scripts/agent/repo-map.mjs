#!/usr/bin/env node
/**
 * Deterministic, compact repository map for AI coding agents.
 * Prints API routes, module files with exported symbols, and tests with minimal tokens.
 *
 * Usage:
 *   pnpm agent:map
 *   node scripts/agent/repo-map.mjs --module rag
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const args = process.argv.slice(2);
const moduleFlag = args.indexOf("--module");
const moduleFilter = moduleFlag >= 0 ? args[moduleFlag + 1] : null;

function walk(dir) {
  const results = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) results.push(...walk(full));
    else results.push(full);
  }
  return results.sort();
}

function rel(file) {
  return path.relative(ROOT, file).split(path.sep).join("/");
}

function exportsOf(file) {
  const text = readFileSync(file, "utf8");
  const names = [];
  const pattern = /^export\s+(?:async\s+)?(?:function|const|class|type|interface)\s+([A-Za-z0-9_]+)/gm;
  let match;
  while ((match = pattern.exec(text)) !== null) {
    names.push(match[1]);
  }
  return names;
}

const srcFiles = walk(path.join(ROOT, "src")).filter((f) => /\.(ts|tsx)$/.test(f));
const routes = srcFiles.filter((f) => rel(f).endsWith("/route.ts"));
const modules = srcFiles.filter((f) => {
  const r = rel(f);
  if (!r.startsWith("src/modules/")) return false;
  if (r.includes("/components/")) return false;
  if (moduleFilter && !r.startsWith(`src/modules/${moduleFilter}/`)) return false;
  return true;
});

if (!moduleFilter) {
  console.log(`ROUTES (${routes.length}):`);
  for (const route of routes) console.log(`  ${rel(route)}`);
  console.log("");
}

console.log(`MODULES (${modules.length}):`);
for (const file of modules) {
  const list = exportsOf(file);
  console.log(`  ${rel(file)}${list.length ? ` -> ${list.slice(0, 8).join(", ")}${list.length > 8 ? ", ..." : ""}` : ""}`);
}
