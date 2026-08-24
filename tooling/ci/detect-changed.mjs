#!/usr/bin/env node
/**
 * Emits the capability ids touched by this change, as GITHUB_OUTPUT lines.
 * Every downstream job runs as a matrix over these, so one capability failing
 * never blocks an unrelated one from shipping the same week.
 */
import { execFileSync } from "node:child_process";

const base =
  process.env.GITHUB_BASE_REF
    ? `origin/${process.env.GITHUB_BASE_REF}`
    : process.env.GITHUB_EVENT_BEFORE || "HEAD~1";

let files = [];
try {
  files = execFileSync("git", ["diff", "--name-only", `${base}...HEAD`], { encoding: "utf8" })
    .split("\n")
    .filter(Boolean);
} catch {
  files = execFileSync("git", ["diff", "--name-only", "HEAD~1"], { encoding: "utf8" })
    .split("\n")
    .filter(Boolean);
}

const ids = [...new Set(
  files
    .filter((f) => f.startsWith("capabilities/"))
    .map((f) => f.split("/")[1])
    .filter(Boolean),
)];

// A change to the schema or to a primitive can break every capability, so it
// fans out to all of them rather than none.
const sweeping = files.some((f) => f.startsWith("schemas/") || f.startsWith("packages/primitives/"));
if (sweeping) {
  const { readdirSync } = await import("node:fs");
  for (const d of readdirSync("capabilities", { withFileTypes: true })) {
    if (d.isDirectory()) ids.push(d.name);
  }
}

const unique = [...new Set(ids)];
console.log(`ids=${JSON.stringify(unique)}`);
console.log(`any=${unique.length > 0}`);
