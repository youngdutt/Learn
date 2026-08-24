# Handoff — start here

You are picking up Citeseen after a design session. Everything in this repo except
the runtime is done and deliberate. Read `CLAUDE.md` first; it carries the rules.

## Before the first session

```bash
gh repo create citeseen/citeseen --private --source=. --remote=origin --push
git branch staging && git push -u origin staging
npm install
node tooling/ci/invariants.mjs      # should pass with 5 warnings, 0 errors
```

Three Vercel projects per `ENVIRONMENTS.md`. Do this first — it takes half an hour and
every later PR becomes self-demonstrating.

## What exists, honestly

**Done and tested**

| | |
|---|---|
| `schemas/capability.schema.json` | The contract. Validated, negative-tested. |
| `capabilities/instagram-static-ads/` | Reference manifest, v1.4.0. Passes. |
| `tooling/ci/invariants.mjs` | 15 cross-manifest checks, all negative-tested. |
| `tooling/ci/detect-changed.mjs` | CI matrix fan-out. |
| `.github/workflows/ship.yml`, `promote.yml` | Complete; call scripts that don't exist yet. |
| `pricing.config.yaml`, `PRICING.md` | Meter, margin floor, free-trial caps. |

**Skeleton — contracts defined, bodies missing**

- `packages/runtime/src/engine.ts` — Inngest executor. Imports `./types`, `./refs`,
  `./cost`, `@citeseen/primitives`. None of those exist.
- Thirteen `tooling/ci/*.mjs` and `tooling/gen/*.mjs` scripts. Each exits 1 with its
  own name. Their contracts are in the workflow files that call them.

**Not started:** `packages/primitives`, `context`, `router`, `connectors`, `evals`;
`apps/web`, `apps/marketing`, `apps/docs`.

## Session 1

**Goal: one manifest executes end to end on a local machine.**

1. `packages/runtime` — `types.ts`, `refs.ts` (the `${inputs.x}` / `${steps.y.z}`
   resolver), `cost.ts` (the ledger `engine.ts` already calls), and the primitive
   registry. `engine.ts` is written; make its imports real rather than rewriting it.
2. `packages/primitives` — the six `instagram-static-ads` uses. Make `context.load`
   and `llm.structured` real; the `image.*` three can return fixtures behind the real
   interface for now. Register each in `taxonomy/primitives.yaml`.
3. `packages/evals` — harness plus the `schema`, `rubric`, `assertion` graders, and
   **per-step cost recording**. `PRICING.md` depends on that number being real.
4. `tooling/ci/run-evals.mjs` and `validate-all.mjs`.

**Done when:** triggering `capability/instagram-static-ads.requested` locally runs all
seven graph steps and produces artifacts, and `node tooling/ci/run-evals.mjs
instagram-static-ads` reports a pass rate and a per-run cost.

Deliberately not in session 1: the router, the apps, `tooling/gen`, `promote.yml`'s
scripts.

## Decisions already made — don't relitigate

- **Inngest** for execution. Graph steps map to Inngest steps. Do not hand-roll retry,
  queueing, concurrency, or resume.
- **Vercel**, three projects, one repo.
- **A capability is data.** No code path may branch on a capability id.
- **Docs ship at merge; marketing waits for the publish gate.** Not a bug.
- **Billing is per named unit** (`pricing.meter.counts`), not per output item.
- `publishGate.requiresHumanReview` and `docs.reviewOnMajor` are `const: true`.

## Where a fresh session tends to go wrong

- Writing an input form by hand. The form is `runtime.inputs` rendered. There is never
  a second copy of the input shape.
- Adding retry/backoff logic to the runtime. That's Inngest's job.
- Solving a capability's problem inside the runtime instead of adding a primitive.
- Making image generation real in session 1. It's slow, expensive, and not the risky
  part — the graph executor is.
- Treating the stub scripts as scaffolding to redesign. Their contracts are in
  `ship.yml` and `promote.yml`; implement against those.

## Still open, and genuinely undecided

- **Capabilities #2 and #3.** One must be an *executing* capability (`receipts: true`)
  so the runtime is forced to handle credentials, side effects, and partial failure
  before those assumptions harden. Manual Backlinks Creation is the obvious candidate.
- **Fixture consent.** Harvesting customer output for public pages needs an opt-in and
  a scrubbing standard. Required before the first harvest, not before the first code.
- **Router precision at scale.** Plan the fix before ~150 capabilities.
- **Agency sub-accounts** with separate credit pools are not modelled at all.

## Kickoff prompt

Paste this into a fresh Claude Code session in the repo root:

> I'm building Citeseen. Read `CLAUDE.md`, `HANDOFF.md`, and `ARCHITECTURE.md` before
> doing anything, then read `capabilities/instagram-static-ads/manifest.yaml` and
> `packages/runtime/src/engine.ts` — the engine is written and its imports don't exist
> yet.
>
> Session 1 goal from `HANDOFF.md`: make one manifest execute end to end locally.
> Build `packages/runtime` (types, refs, cost, primitive registry), the six primitives
> that manifest uses, and `packages/evals` with per-step cost recording. Stub the
> `image.*` primitives behind their real interfaces; make `context.load` and
> `llm.structured` real.
>
> The rule that matters most: a capability is data, not code. If you find yourself
> writing anything that names a specific capability outside `capabilities/`, stop and
> tell me — the answer is a new primitive.
>
> Start by reading, then give me your plan before writing code.
