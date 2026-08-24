/**
 * The manifest executor.
 *
 * This file must never learn the name of a single capability. It takes a
 * manifest and runs it. Every behaviour a capability needs is either expressed
 * in the manifest or lives in a primitive.
 *
 * Durability, retry, concurrency, and resume-after-failure come from Inngest
 * steps — do not reimplement any of them here. Each graph step becomes one
 * `step.run`, which means a failed run resumes at the failed step rather than
 * re-billing every model call that already succeeded.
 */

import { Inngest } from "inngest";
import type { CapabilityManifest, GraphStep } from "./types.js";
import { resolveRefs } from "./refs.js";
import { getPrimitive } from "@citeseen/primitives";
import { CostLedger } from "./cost.js";

export const inngest = new Inngest({
  id: "citeseen",
  // Environment selection is automatic on Vercel via VERCEL_GIT_COMMIT_REF,
  // so every preview deploy runs in its own isolated Inngest environment
  // with the same keys. See ENVIRONMENTS.md.
});

export interface RunContext {
  accountId: string;
  capabilityId: string;
  version: string;
  inputs: Record<string, unknown>;
}

/**
 * Builds one Inngest function per capability, from its manifest.
 * Called at boot for every manifest in the registry — capabilities are data,
 * so this is a loop, not a file per capability.
 */
export function createCapabilityFunction(manifest: CapabilityManifest) {
  return inngest.createFunction(
    {
      id: `capability-${manifest.id}`,
      name: manifest.name,
      concurrency: { limit: manifest.runtime.limits.maxConcurrency ?? 4 },
      timeouts: { finish: `${manifest.runtime.limits.timeoutSeconds}s` },
      retries: 0, // per-step retries are declared in the manifest, not globally
    },
    { event: `capability/${manifest.id}.requested` },
    async ({ event, step, logger }) => {
      const ctx = event.data as RunContext;
      const ledger = new CostLedger(manifest.runtime.limits.maxCostUnits);
      const results: Record<string, unknown> = {};

      for (const node of manifest.runtime.graph) {
        assertPrimitiveAllowed(manifest, node);

        if (node.when && !evaluate(node.when, { inputs: ctx.inputs, steps: results })) {
          logger.info(`skip ${node.id} (when=false)`);
          continue;
        }

        results[node.id] = node.forEach
          ? await runFanOut(node, ctx, results, ledger, step, manifest)
          : await runOne(node, ctx, results, ledger, step, manifest);

        // Hard ceiling. Unbounded inference against flat pricing is how these
        // products die; the manifest declares the bound and we enforce it
        // between steps rather than discovering it on the monthly bill.
        ledger.assertWithinBudget(manifest.id, node.id);
      }

      return {
        artifacts: collectArtifacts(manifest, results),
        costUnits: ledger.total(),
        version: manifest.version,
      };
    },
  );
}

async function runOne(
  node: GraphStep,
  ctx: RunContext,
  results: Record<string, unknown>,
  ledger: CostLedger,
  step: { run: <T>(id: string, fn: () => Promise<T>) => Promise<T> },
  manifest: CapabilityManifest,
) {
  const primitive = getPrimitive(node.primitive);
  const args = resolveRefs(node.with ?? {}, { inputs: ctx.inputs, steps: results });

  // Manifest-declared retry maps onto Inngest's step retry semantics.
  const attempts = node.retry?.maxAttempts ?? 1;

  return step.run(`${node.id}`, async () => {
    const out = await primitive.execute(args, {
      accountId: ctx.accountId,
      capabilityId: manifest.id,
      attempts,
      backoff: node.retry?.backoff ?? "exponential",
      onCost: (units: number) => ledger.add(node.id, units),
    });
    return out;
  });
}

async function runFanOut(
  node: GraphStep,
  ctx: RunContext,
  results: Record<string, unknown>,
  ledger: CostLedger,
  step: { run: <T>(id: string, fn: () => Promise<T>) => Promise<T> },
  manifest: CapabilityManifest,
) {
  const items = resolveRefs(node.forEach!, { inputs: ctx.inputs, steps: results });
  if (!Array.isArray(items)) {
    throw new TypeError(
      `${manifest.id}.${node.id}: forEach must resolve to an array, got ${typeof items}`,
    );
  }

  // Each element is its own step, so a partial failure re-runs only the failed
  // element on resume. This is the single biggest cost saver in the runtime.
  return Promise.all(
    items.map((item, i) =>
      step.run(`${node.id}[${i}]`, async () => {
        const primitive = getPrimitive(node.primitive);
        const args = resolveRefs(node.with ?? {}, {
          inputs: ctx.inputs,
          steps: results,
          item,
        });
        return primitive.execute(args, {
          accountId: ctx.accountId,
          capabilityId: manifest.id,
          attempts: node.retry?.maxAttempts ?? 1,
          backoff: node.retry?.backoff ?? "exponential",
          onCost: (units: number) => ledger.add(node.id, units),
        });
      }),
    ),
  );
}

/**
 * The allowlist in `runtime.primitives` is enforced at execution, not merely
 * documented. CI checks it too, but a manifest could reach the registry by
 * another path and this is cheap.
 */
function assertPrimitiveAllowed(manifest: CapabilityManifest, node: GraphStep) {
  if (!manifest.runtime.primitives.includes(node.primitive)) {
    throw new Error(
      `${manifest.id}.${node.id}: primitive "${node.primitive}" is not in runtime.primitives`,
    );
  }
}

function collectArtifacts(manifest: CapabilityManifest, results: Record<string, unknown>) {
  return Object.fromEntries(
    manifest.runtime.outputs.artifacts.map((a) => [a.key, results[a.key] ?? null]),
  );
}

declare function evaluate(expr: string, scope: Record<string, unknown>): boolean;
