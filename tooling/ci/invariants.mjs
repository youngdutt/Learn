#!/usr/bin/env node
/**
 * Cross-manifest invariants the JSON Schema cannot express.
 *
 * These are the checks that stop a 1,000-capability repo from rotting. Each one
 * exists because of a specific failure mode:
 *
 *   unique ids            -> registry collisions, orphaned analytics
 *   immutable ids         -> dead links, broken saved runs
 *   correct semver bump   -> silent breaking changes for API consumers
 *   primitives allowlisted-> runtime escapes the declared sandbox
 *   primitives exist      -> capability ships referencing nothing
 *   unique targetQuery    -> two pages cannibalising one query
 *   related ids resolve   -> internal links 404
 *   category exists       -> catalog nav breaks
 *   receipts on actions   -> an executing capability with no proof it executed
 *   non-empty context     -> a prompt wrapper shipped by accident
 *
 * Usage:  node tooling/ci/invariants.mjs [capabilityId ...]
 *         (no args = check every manifest)
 */

import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { parse } from "yaml";

const ROOT = new URL("../../", import.meta.url).pathname;
const CAP_DIR = join(ROOT, "capabilities");

const errors = [];
const warnings = [];
const fail = (id, msg) => errors.push(`${id}: ${msg}`);
const warn = (id, msg) => warnings.push(`${id}: ${msg}`);

function loadAll() {
  return readdirSync(CAP_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => {
      const path = join(CAP_DIR, d.name, "manifest.yaml");
      if (!existsSync(path)) return null;
      return { dir: d.name, path, doc: parse(readFileSync(path, "utf8")) };
    })
    .filter(Boolean);
}

function previousVersion(path) {
  try {
    const prev = execFileSync("git", ["show", `HEAD:${path.replace(ROOT, "")}`], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    return parse(prev);
  } catch {
    return null; // new capability
  }
}

function cmpSemver(a, b) {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    if (pa[i] !== pb[i]) return pa[i] - pb[i];
  }
  return 0;
}

const all = loadAll();
const only = process.argv.slice(2);
const targets = only.length ? all.filter((m) => only.includes(m.doc.id)) : all;

// ---- global uniqueness, computed across every manifest, not just changed ones
const byId = new Map();
const byQuery = new Map();
for (const m of all) {
  if (byId.has(m.doc.id)) fail(m.doc.id, `duplicate id, also in capabilities/${byId.get(m.doc.id)}`);
  byId.set(m.doc.id, m.dir);

  // Query uniqueness is checked ACROSS SURFACES, not within them. Three
  // surfaces per capability means we generate the chance to cannibalise
  // ourselves three times as fast. See SURFACES.md.
  const surfaceQueries = [
    ["landing", m.doc.marketing?.seo?.targetQuery],
    ["docs", m.doc.docs?.seo?.targetQuery],
    ...(m.doc.marketing?.seo?.secondaryQueries ?? []).map((s) => ["landing:secondary", s]),
  ];
  for (const [surface, raw] of surfaceQueries) {
    const q = raw?.trim().toLowerCase();
    if (!q) continue;
    if (byQuery.has(q)) {
      fail(m.doc.id, `${surface} targetQuery "${q}" already claimed by ${byQuery.get(q)} — self-cannibalisation`);
    }
    byQuery.set(q, `${m.doc.id} (${surface})`);
  }
}

const pricingConfig = parse(readFileSync(join(ROOT, "pricing.config.yaml"), "utf8"));

/**
 * Margin and metering. The two checks here exist because pricing errors are silent:
 * nothing crashes, the product works, and you find out at the first invoice that the
 * heaviest users are the least profitable.
 */
function checkPricing(id, doc) {
  const p = doc.pricing;
  if (!p) return;

  // 1. meter.counts must name something real
  const c = p.meter.counts;
  const inputs = Object.keys(doc.runtime.inputs.properties ?? {});
  const artifactKeys = (doc.runtime.outputs.artifacts ?? []).map((a) => a.key);
  const ok =
    c === "run" ||
    inputs.includes(c) ||
    (c.startsWith("artifact:") && artifactKeys.includes(c.slice(9)));
  if (!ok) {
    fail(id, `pricing.meter.counts "${c}" is not 'run', an input property, or artifact:<key>`);
  }

  // 2. margin at p95, against the repo-level credit and cost-unit values
  const revenueUsd = p.creditsPerUnit * pricingConfig.creditValueUsd;
  const costUsd = (p.cost.p95UnitCost ?? p.cost.expectedUnitCost) * pricingConfig.costUnitUsd;
  const margin = revenueUsd / costUsd;
  const floor = Math.max(p.cost.marginFloor ?? 3, pricingConfig.minimumMarginFloor);
  if (margin < floor) {
    fail(
      id,
      `margin ${margin.toFixed(2)}x at p95 is below the floor of ${floor}x ` +
        `($${revenueUsd.toFixed(4)} revenue vs $${costUsd.toFixed(4)} cost per ${p.meter.unit}) — ` +
        `raise creditsPerUnit to ${Math.ceil((floor * costUsd) / pricingConfig.creditValueUsd)} or cut the cost`,
    );
  } else if (margin < floor * 1.2) {
    warn(id, `margin ${margin.toFixed(2)}x at p95 is close to the ${floor}x floor — little headroom for model price moves`);
  }

  // 3. THE IMPORTANT ONE. Billing on fewer axes than cost scales on means the
  //    heaviest users are the least profitable, and nothing anywhere else notices.
  const billed = new Set([c, "run"]);
  for (const k of Object.keys(p.meter.includedPerUnit ?? {})) billed.add(k);
  const unpriced = (p.cost.scalesWith ?? []).filter((axis) => !billed.has(axis));
  if (unpriced.length) {
    fail(
      id,
      `cost scales with [${unpriced.join(", ")}] but nothing bills for it — ` +
        `add to meter.includedPerUnit + overagePerExtra, or bill on it directly`,
    );
  }
  for (const k of Object.keys(p.meter.includedPerUnit ?? {})) {
    if (!(p.meter.overagePerExtra ?? {})[k]) {
      warn(id, `meter bundles "${k}" but declares no overagePerExtra — usage past the bundle is served at a loss`);
    }
  }

  // 4. free demos are an unauthenticated endpoint with a model bill behind them
  const ft = p.freeTrial;
  if (doc.marketing?.proof?.liveDemo) {
    if (!(ft?.runs > 0)) fail(id, "proof.liveDemo is true but pricing.freeTrial.runs is 0 — the demo cannot run");
    if (!ft?.dailyCostCeiling) fail(id, "a live demo without freeTrial.dailyCostCeiling is an unbounded public bill");
    if (!ft?.maxUnitsPerRun) warn(id, "freeTrial has no maxUnitsPerRun — a scripted demo can request the maximum every time");
  }
}

const categories = new Set(
  parse(readFileSync(join(ROOT, "taxonomy/categories.yaml"), "utf8")).categories.map((c) => c.id),
);
const primitives = new Map(
  parse(readFileSync(join(ROOT, "taxonomy/primitives.yaml"), "utf8")).primitives.map((p) => [
    p.name,
    p.status,
  ]),
);

for (const { dir, path, doc } of targets) {
  const id = doc.id;

  if (id !== dir) fail(id, `directory is capabilities/${dir} but id is "${id}" — they must match`);
  if (!categories.has(doc.category)) fail(id, `category "${doc.category}" not in taxonomy/categories.yaml`);

  // primitives: declared, existing, not deprecated, and actually used
  const declared = new Set(doc.runtime.primitives);
  const used = new Set(doc.runtime.graph.map((s) => s.primitive));
  for (const p of used) {
    if (!declared.has(p)) fail(id, `graph uses "${p}" but it is not in runtime.primitives`);
    if (!primitives.has(p)) fail(id, `primitive "${p}" does not exist in taxonomy/primitives.yaml`);
    if (primitives.get(p) === "deprecated") fail(id, `primitive "${p}" is deprecated`);
    if (primitives.get(p) === "planned") warn(id, `primitive "${p}" is still 'planned' — cannot ship until stable`);
  }
  for (const p of declared) if (!used.has(p)) warn(id, `declares "${p}" but never uses it`);

  // graph step ids unique
  const seen = new Set();
  for (const s of doc.runtime.graph) {
    if (seen.has(s.id)) fail(id, `duplicate graph step id "${s.id}"`);
    seen.add(s.id);
  }

  // executing capabilities must produce receipts
  const hasAction = doc.runtime.outputs.artifacts.some((a) => a.kind === "external_action");
  if (hasAction && doc.runtime.outputs.receipts !== true) {
    fail(id, "has an external_action artifact but outputs.receipts is not true");
  }

  // the moat check
  if (!doc.runtime.context?.length) {
    const approved = (process.env.PR_LABELS ?? "").includes("prompt-wrapper-approved");
    if (!approved) {
      fail(id, "runtime.context is empty — this is a prompt wrapper. Label the PR 'prompt-wrapper-approved' to override.");
    }
  }

  // internal links resolve
  for (const rel of doc.marketing?.seo?.relatedCapabilities ?? []) {
    if (!byId.has(rel)) warn(id, `relatedCapabilities references "${rel}" which does not exist yet`);
  }

  // fixtures referenced actually exist
  for (const f of doc.marketing?.proof?.fixtures ?? []) {
    if (!existsSync(join(CAP_DIR, dir, f))) warn(id, `fixture ${f} not present (harvested by promote.yml)`);
  }
  checkPricing(id, doc);

  // eval dir exists
  if (!existsSync(join(CAP_DIR, dir, doc.quality.evals.path))) {
    fail(id, `quality.evals.path "${doc.quality.evals.path}" does not exist`);
  }

  // docs surface
  if (doc.docs?.handwritten && !existsSync(join(CAP_DIR, dir, doc.docs.handwritten))) {
    fail(id, `docs.handwritten "${doc.docs.handwritten}" does not exist`);
  }
  if (doc.docs?.sections?.includes("failure-modes") && !doc.docs.failureModes?.length) {
    fail(id, "docs.sections includes 'failure-modes' but docs.failureModes is empty");
  }
  if (doc.docs?.sections?.includes("connectors") && !doc.runtime.connectors?.length) {
    warn(id, "docs.sections includes 'connectors' but the capability declares none — section will render empty");
  }
  if (!doc.docs?.failureModes?.length) {
    warn(id, "no docs.failureModes — this is the highest-leverage docs section and deflects the most support");
  }
  // docs target how-to intent; landing targets tool intent. Not enforceable
  // precisely, but the common mistake is catchable.
  const dq = doc.docs?.seo?.targetQuery?.toLowerCase() ?? "";
  if (dq && !/\b(how|why|when|what|which|can i|does)\b/.test(dq)) {
    warn(id, `docs targetQuery "${dq}" does not read as how-to intent — is this the landing page's query?`);
  }

  // semver correctness vs the previous commit.
  // Only enforced when the manifest actually changed — a sweeping run
  // (schema or primitive edit) re-checks every capability, and unchanged
  // ones must not be forced to bump.
  const prev = previousVersion(path);
  const changed = prev && JSON.stringify(prev) !== JSON.stringify(doc);
  if (prev && changed) {
    if (cmpSemver(doc.version, prev.version) <= 0) {
      fail(id, `version ${doc.version} must be greater than ${prev.version}`);
    }
    if (prev.id !== doc.id) fail(id, `id changed from "${prev.id}" — ids are immutable`);

    const contractChanged =
      JSON.stringify(prev.runtime.inputs) !== JSON.stringify(doc.runtime.inputs) ||
      JSON.stringify(prev.runtime.outputs) !== JSON.stringify(doc.runtime.outputs);
    const majorBumped = doc.version.split(".")[0] !== prev.version.split(".")[0];
    if (contractChanged && !majorBumped) {
      fail(id, "runtime.inputs/outputs changed without a MAJOR version bump");
    }

    const latest = doc.changelog?.[0]?.version;
    if (latest !== doc.version) {
      fail(id, `changelog is missing an entry for ${doc.version} (newest entry is ${latest ?? "none"})`);
    }
  }
}

for (const w of warnings) console.warn(`WARN  ${w}`);
for (const e of errors) console.error(`FAIL  ${e}`);

console.log(
  `\nchecked ${targets.length} capabilit${targets.length === 1 ? "y" : "ies"} — ` +
    `${errors.length} error(s), ${warnings.length} warning(s)`,
);
process.exit(errors.length ? 1 : 0);
