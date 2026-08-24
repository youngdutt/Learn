/**
 * context.load — reads slices of the customer's business context graph.
 *
 * The real graph lives behind packages/context eventually; this implementation
 * is the file-backed store that package will replace, behind the same shape:
 * one JSON document per account, keyed by slice name. The primitive itself is
 * final — callers only ever see { <slice>: data }.
 *
 * Store location: CITESEEN_CONTEXT_DIR, else <root>/.data/context.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { repoRoot } from "./root.js";
import { ContextStoreError, type Primitive, type PrimitiveContext } from "./types.js";

interface PriorOutputsFilter {
  limit?: number;
  [field: string]: unknown;
}

function storeDir(): string {
  return process.env["CITESEEN_CONTEXT_DIR"] ?? join(repoRoot(), ".data", "context");
}

export const contextLoad: Primitive = {
  name: "context.load",
  async execute(args: Record<string, unknown>, ctx: PrimitiveContext): Promise<unknown> {
    const slices = args["slices"];
    if (!Array.isArray(slices) || slices.length === 0) {
      throw new ContextStoreError("context.load requires a non-empty `slices` array");
    }
    const path = join(storeDir(), `${ctx.accountId}.json`);
    if (!existsSync(path)) {
      throw new ContextStoreError(
        `no context for account "${ctx.accountId}" (expected ${path}) — ` +
          `a capability with no business context is a prompt wrapper; seed the store first`,
      );
    }
    const account = JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const slice of slices as string[]) {
      let value = account[slice] ?? null;
      if (slice === "prior_outputs" && Array.isArray(value) && args["priorOutputsFilter"]) {
        const { limit, ...match } = args["priorOutputsFilter"] as PriorOutputsFilter;
        value = value.filter((item) =>
          Object.entries(match).every(
            (entry) => (item as Record<string, unknown>)[entry[0]] === entry[1],
          ),
        );
        if (typeof limit === "number") value = (value as unknown[]).slice(0, limit);
      }
      out[slice] = value;
    }
    return out;
  },
};
