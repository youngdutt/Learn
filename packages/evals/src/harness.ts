/**
 * The eval harness. Runs each golden case through executeGraph — the SAME
 * executor production uses, on a LocalStepRunner instead of Inngest — and
 * grades the artifacts. Per-step cost comes from the run's own CostLedger;
 * evals never computes a second copy of cost (PRICING.md).
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse as parseYaml } from "yaml";
import { repoRoot, stubMode } from "@citeseen/primitives";
import {
  CostLedger,
  LocalStepRunner,
  executeGraph,
  loadManifest,
  type CapabilityManifest,
} from "@citeseen/runtime";
import { runCheck, type GraderScope } from "./graders.js";
import type { CaseResult, EvalCase, EvalReport } from "./types.js";

export interface RunEvalsOptions {
  root?: string;
  accountId?: string;
  /** Directory of per-account context JSON (defaults to this package's fixtures). */
  contextDir?: string;
  log?: (msg: string) => void;
}

function evalsFixtureContextDir(root: string): string {
  return join(root, "packages", "evals", "fixtures", "context");
}

export function loadCases(manifest: CapabilityManifest, root: string): EvalCase[] {
  const dir = join(root, "capabilities", manifest.id, manifest.quality.evals.path);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith(".yaml") || f.endsWith(".yml"))
    .sort()
    .map((f) => parseYaml(readFileSync(join(dir, f), "utf8")) as EvalCase);
}

export async function runCapabilityEvals(
  capabilityId: string,
  options: RunEvalsOptions = {},
): Promise<EvalReport> {
  const root = options.root ?? repoRoot();
  const manifest = loadManifest(capabilityId, root);
  const cases = loadCases(manifest, root);
  const log = options.log ?? (() => undefined);

  if (!process.env["CITESEEN_CONTEXT_DIR"]) {
    process.env["CITESEEN_CONTEXT_DIR"] = options.contextDir ?? evalsFixtureContextDir(root);
  }

  const results: CaseResult[] = [];
  for (const evalCase of cases) {
    log(`case: ${evalCase.name}`);
    results.push(await runCase(manifest, evalCase, options));
  }

  const passRate = results.length
    ? results.filter((r) => r.passed).length / results.length
    : 0;
  const unitCosts = results
    .map((r) => r.unitCost)
    .filter((u): u is number => u !== null)
    .sort((a, b) => a - b);
  const skippedGraders = results.reduce(
    (n, r) => n + r.graders.filter((g) => g.skipped).length,
    0,
  );

  return {
    capability: manifest.id,
    version: manifest.version,
    mode: stubMode() ? "model-stub" : "real",
    generatedAt: new Date().toISOString(),
    minPassRate: manifest.quality.evals.minPassRate,
    passRate,
    passed: results.length > 0 && passRate >= manifest.quality.evals.minPassRate,
    skippedGraders,
    cases: results,
    cost: {
      totalUnits: results.reduce((sum, r) => sum + r.costUnits, 0),
      medianUnitCost: percentile(unitCosts, 0.5),
      p95UnitCost: percentile(unitCosts, 0.95),
    },
  };
}

async function runCase(
  manifest: CapabilityManifest,
  evalCase: EvalCase,
  options: RunEvalsOptions,
): Promise<CaseResult> {
  const ledger = new CostLedger(manifest.runtime.limits.maxCostUnits);
  const step = new LocalStepRunner(manifest.runtime.limits.maxConcurrency ?? 4);
  const started = Date.now();

  let artifacts: Record<string, unknown> = {};
  let error: string | undefined;
  try {
    const run = await executeGraph(
      manifest,
      {
        accountId: options.accountId ?? "eval-account",
        capabilityId: manifest.id,
        version: manifest.version,
        inputs: evalCase.inputs,
      },
      step,
      { ledger },
    );
    artifacts = run.artifacts;
  } catch (err) {
    error = err instanceof Error ? err.message : String(err);
  }
  const durationMs = Date.now() - started;
  const costUnits = ledger.total();

  const graders = [];
  if (!error) {
    const scope: GraderScope = { inputs: evalCase.inputs, artifacts, costUnits };
    for (const check of evalCase.checks) {
      try {
        graders.push(await runCheck(check, scope, manifest.id));
      } catch (err) {
        graders.push({
          grader: check.grader,
          passed: false,
          detail: `grader crashed: ${err instanceof Error ? err.message : String(err)}`,
        });
      }
    }
  }

  const billableUnits = computeBillableUnits(manifest, evalCase.inputs, artifacts);
  return {
    name: evalCase.name,
    // Skipped graders (rubric under model-stub) neither pass nor fail the case.
    passed: !error && graders.filter((g) => !g.skipped).every((g) => g.passed),
    ...(error ? { error } : {}),
    durationMs,
    costUnits,
    billableUnits,
    unitCost: billableUnits ? costUnits / billableUnits : null,
    costPerStep: ledger.perStep(),
    stepTimings: step.timings,
    graders,
  };
}

/** The billable quantity per pricing.meter.counts — 'run', an input name, or artifact:<key>. */
function computeBillableUnits(
  manifest: CapabilityManifest,
  inputs: Record<string, unknown>,
  artifacts: Record<string, unknown>,
): number | null {
  const meter = (manifest.pricing as { meter?: { counts?: string } }).meter;
  const counts = meter?.counts;
  if (!counts) return null;
  if (counts === "run") return 1;
  if (counts.startsWith("artifact:")) {
    const value = artifacts[counts.slice(9)];
    return Array.isArray(value) ? value.length : null;
  }
  const value = inputs[counts];
  return typeof value === "number" ? value : null;
}

function percentile(sorted: number[], p: number): number | null {
  if (sorted.length === 0) return null;
  const idx = Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1);
  return sorted[Math.max(0, idx)] ?? null;
}
