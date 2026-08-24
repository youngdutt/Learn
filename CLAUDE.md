# Citeseen — standing instructions

Read this before changing anything in this repo.

## The one rule

**A Capability is data, not code.**

Adding or changing a Capability means editing `capabilities/<id>/manifest.yaml`
and its eval cases. Nothing else.

If you are about to do any of the following, stop — you are solving the problem
in the wrong place:

- writing a code path that branches on a capability id
- adding a file under `packages/` that names a specific capability
- special-casing one capability inside a primitive
- inlining bespoke logic in a manifest that other capabilities will need

The correct move in every one of those cases is to add or extend a **primitive**
in `packages/primitives`, which every future capability then gets for free.
Primitives are the scarce, carefully designed resource. Target 20–30 of them
total. Capabilities are compositions.

This is not style preference. It is the only thing that makes a weekly shipping
cadence survivable at 50 capabilities and possible at 1,000. A repo where
capability #200 needed its own code path is a repo where capability #201 takes
a week.

## Definitions of done

**A capability change is done when:**
- `manifest.yaml` validates against `schemas/capability.schema.json`
- `version` is bumped, and correctly — MAJOR for any `runtime.inputs` or
  `runtime.outputs` change, MINOR for a new optional input, PATCH for graph or
  prompt tuning
- eval cases exist for the new behaviour and the suite clears
  `quality.evals.minPassRate`
- `chat.examples` and `chat.notWhen` cover the change, and router evals pass
  **against the whole registry**, not just this capability
- a `changelog` entry is appended (CI fails if the newest entry does not match
  `version`)
- `docs.failureModes` covers anything new that can go wrong

**A primitive change is done when:**
- it is generic — no capability name appears anywhere in it
- it is registered in `taxonomy/primitives.yaml`
- existing capabilities using it still pass their evals
- its failure modes are typed, not thrown strings

## Things that are load-bearing and easy to break

- **`runtime.inputs` is a JSON Schema and drives three surfaces**: the in-app
  form, the chat router's argument extraction, and API validation. Never
  hand-write a form. Never write a second copy of the input shape.
- **`runtime.context` must be non-empty.** A capability that reads nothing about
  the customer's business is a prompt wrapper — something a $20 ChatGPT seat
  replaces. CI fails an empty one unless the PR carries `prompt-wrapper-approved`.
- **`marketing.seo.targetQuery` is globally unique.** Two pages chasing one query
  is self-cannibalisation. CI enforces this.
- **`outputs.receipts` must be true whenever any artifact is `external_action`.**
  A capability that changes something outside Citeseen must persist verifiable
  evidence it happened. No exceptions.
- **`publishGate.requiresHumanReview` is `const: true` in the schema.** It is not
  configurable. Do not try to make it configurable.
- **Docs ship at merge; marketing waits for the gate.** Different readers,
  different problems. Do not "fix" this asymmetry. See `SURFACES.md`.
- **`docs.reviewOnMajor` is `const: true`.** A MAJOR bump changed the contract,
  so the regenerated article needs a human and a migration note.
- **`pricing.meter.counts` names the billable quantity explicitly.** Never reintroduce
  a vague meter. `cost.scalesWith` lists what actually drives spend; CI fails when
  something in it is billed by nothing, which is how margin inverts on heavy users
  without anything crashing. See `PRICING.md`.
- **A capability with `proof.liveDemo` must cap its free trial.** That demo is an
  unauthenticated endpoint with the model bill behind it.
- **Query intent is separated across all three surfaces.** Docs take how-to
  queries, the landing page takes tool queries, the blog takes problem queries.
  CI checks `targetQuery` uniqueness across every surface of every capability.

## Two pipelines, never merged

- `ship.yml` — on merge. Validates, runs evals, publishes the manifest to the
  runtime registry behind a flag, and publishes or edits the docs article.
  Users get the capability and its documentation together.
- `promote.yml` — on a schedule. Checks whether the capability has real runs from
  real accounts, and only then generates the public landing page and blog post
  into a review PR.

Do not add marketing generation to `ship.yml`. The delay is the entire point: a
public page must never exist before the substance it describes. See
`ARCHITECTURE.md`.

## Stack

- **Execution**: Inngest. Manifest graph steps map to Inngest steps — that is
  where `forEach`, `retry`, concurrency, and resume-after-failure come from.
  Do not hand-roll retry or queueing logic in the runtime.
- **Hosting**: Vercel, three projects (`apps/web`, `apps/marketing`,
  `apps/docs`) from this monorepo. See `ENVIRONMENTS.md`.
- **Language**: TypeScript, strict. `.mjs` for CI scripts under `tooling/`.

## When asked to "add a capability"

1. Read an existing manifest first — `capabilities/instagram-static-ads/manifest.yaml`
   is the reference.
2. Check `taxonomy/primitives.yaml`. Compose from what exists.
3. If a needed primitive is missing, propose it as a separate change and say so
   before writing the manifest.
4. Write eval cases before, or alongside, the graph — not after.
5. Fill in `docs.failureModes` — symptom, cause, resolution. It is the
   highest-leverage section in the article and the one a generator cannot
   invent. Put real judgement in `docs.handwritten`: when not to use this, what
   it deliberately does not do.
6. Do not write the landing page or blog post. `promote.yml` generates those,
   and only once the capability has earned them. Do not hand-write the docs
   article either — `ship.yml` generates it from the manifest.
