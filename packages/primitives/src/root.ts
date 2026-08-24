/**
 * Repo-root discovery, so primitives can load data (templates, model config,
 * capability step schemas) without anyone passing absolute paths through
 * manifests. CITESEEN_ROOT overrides; otherwise walk up from cwd until a
 * directory containing capabilities/ appears.
 */
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";

let cached: string | null = null;

export function repoRoot(): string {
  if (cached) return cached;
  const fromEnv = process.env["CITESEEN_ROOT"];
  if (fromEnv) return (cached = fromEnv);
  let dir = process.cwd();
  for (;;) {
    if (existsSync(join(dir, "capabilities"))) return (cached = dir);
    const parent = dirname(dir);
    if (parent === dir) {
      throw new Error(
        "cannot locate repo root (no capabilities/ dir above cwd) — set CITESEEN_ROOT",
      );
    }
    dir = parent;
  }
}
