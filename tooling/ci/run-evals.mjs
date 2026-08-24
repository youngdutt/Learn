#!/usr/bin/env node
/**
 * Runs a capability's golden cases and gates on quality.evals.minPassRate.
 *
 *   node tooling/ci/run-evals.mjs <capability-id> [--report=eval-report.json]
 *
 * Contract (ship.yml): exit 0 iff the pass rate clears the manifest's gate;
 * write the JSON report when --report is given; record cost per run so a
 * prompt change that quietly doubles spend shows up as a diff, not as a
 * surprise on the monthly bill. Per-step cost comes from the runtime's own
 * ledger — this script never computes cost itself.
 *
 * Model access: ANTHROPIC_API_KEY locally, MODEL_KEYS in CI. With neither,
 * pass --allow-stub (or set CITESEEN_MODEL_STUB=1) to run the graph against
 * the deterministic model stub — shapes and costs are exercised, quality is
 * NOT, and rubric graders are excluded rather than faked.
 */
import { writeFileSync } from "node:fs";
import process from "node:process";

const args = process.argv.slice(2);
const id = args.find((a) => !a.startsWith("--"));
const reportPath = args.find((a) => a.startsWith("--report="))?.slice("--report=".length);
const allowStub = args.includes("--allow-stub");

if (!id) {
  console.error("usage: run-evals.mjs <capability-id> [--report=path] [--allow-stub]");
  process.exit(2);
}

const hasCreds = Boolean(process.env.ANTHROPIC_API_KEY || process.env.MODEL_KEYS);
if (!hasCreds && process.env.CITESEEN_MODEL_STUB !== "1") {
  if (allowStub) {
    process.env.CITESEEN_MODEL_STUB = "1";
  } else {
    console.error(
      "run-evals: no model credentials (ANTHROPIC_API_KEY / MODEL_KEYS).\n" +
        "Set one, or pass --allow-stub to run against the deterministic model stub.",
    );
    process.exit(2);
  }
}

let runCapabilityEvals;
try {
  ({ runCapabilityEvals } = await import("@citeseen/evals"));
} catch (err) {
  console.error(`run-evals: cannot load @citeseen/evals — run \`npm run build\` first (${err.message})`);
  process.exit(2);
}

const report = await runCapabilityEvals(id, { log: (msg) => console.error(`  ${msg}`) });

if (report.mode === "model-stub") {
  console.error(
    "\n⚠ MODEL-STUB MODE — llm.structured returned deterministic schema-shaped output.\n" +
      "  Shapes, refs, budgets and per-step cost were exercised; MODEL QUALITY WAS NOT.\n" +
      `  ${report.skippedGraders} rubric grader(s) were skipped, not passed.\n`,
  );
}

for (const c of report.cases) {
  const flag = c.passed ? "PASS" : "FAIL";
  console.error(`${flag}  ${c.name}  cost=${c.costUnits.toFixed(3)}u` +
    (c.unitCost !== null ? ` (${c.unitCost.toFixed(3)}u/${unitName(report)})` : "") +
    `  ${c.durationMs}ms`);
  for (const [step, units] of Object.entries(c.costPerStep)) {
    console.error(`      ${step.padEnd(14)} ${units.toFixed(4)}u`);
  }
  for (const g of c.graders) {
    const mark = g.skipped ? "skip" : g.passed ? "ok" : "FAIL";
    console.error(`      [${mark}] ${g.grader}${g.target ? ` ${g.target}` : ""}${!g.passed && !g.skipped && g.detail ? ` — ${g.detail}` : ""}`);
  }
  if (c.error) console.error(`      run error: ${c.error}`);
}

console.error(
  `\n${report.capability}@${report.version}: pass rate ${report.passRate.toFixed(2)} ` +
    `(gate ${report.minPassRate}), total cost ${report.cost.totalUnits.toFixed(3)}u, ` +
    `median unit cost ${fmt(report.cost.medianUnitCost)}, p95 ${fmt(report.cost.p95UnitCost)}`,
);

if (reportPath) {
  writeFileSync(reportPath, JSON.stringify(report, null, 2));
  console.error(`report written to ${reportPath}`);
}

process.exit(report.passed ? 0 : 1);

function fmt(n) {
  return n === null ? "n/a" : `${n.toFixed(3)}u`;
}
function unitName(r) {
  return r.cases.length && r.cases[0].billableUnits !== null ? "unit" : "run";
}
