# Citeseen — repo layout and the fan-out contract

## The one rule

**A Capability is data, not code.**

Adding a Capability is a manifest file plus eval cases. If it ever requires an
application deploy, a new code path, or an `if (capabilityId === ...)` branch,
the architecture has drifted and that PR should be rejected. This is the only
thing that makes weekly shipping sustainable at 50 capabilities, and the only
thing that makes it possible at 1,000.

Corollary: the number of **primitives** stays small and excellent. Target 20–30.
Capabilities are compositions of primitives. When a Capability needs something
new, the new thing is a primitive — reusable by every future Capability — not
bespoke code in one manifest's shadow.

## Layout

```
citeseen/
├── schemas/
│   └── capability.schema.json      # the contract. everything validates against this
│
├── taxonomy/
│   ├── categories.yaml             # catalog nav is generated from here
│   └── primitives.yaml             # registry + deprecation status
│
├── capabilities/                   # ~1 dir per Capability. this is the product.
│   └── instagram-static-ads/
│       ├── manifest.yaml           # single source of truth
│       ├── schemas/                # step-local output schemas
│       ├── evals/                  # golden cases — the CI gate
│       └── fixtures/               # real scrubbed outputs, harvested from prod
│
├── packages/
│   ├── runtime/                    # executes a manifest graph. knows nothing
│   │                               #   about any specific Capability.
│   ├── primitives/                 # llm.structured, image.generate, browser.act,
│   │                               #   search.serp, context.load, export.csv, ...
│   ├── connectors/                 # oauth + api clients, credential vault
│   ├── context/                    # the business context graph. THE MOAT.
│   ├── router/                     # chat -> capability + argument extraction
│   └── evals/                      # harness, graders, cost accounting
│
├── apps/
│   ├── web/                        # dashboard + chat. renders the catalog and
│   │                               #   input forms FROM manifests.
│   └── marketing/                  # citeseen.ai. content/ is generated, reviewed,
│                                   #   then merged by a human.
│
├── tooling/
│   ├── ci/                         # validators, invariants, eval runners, gates
│   └── gen/                        # landing-page.mjs, announcement-post.mjs
│
└── .github/workflows/
    ├── ship.yml                    # merge -> users
    └── promote.yml                 # schedule -> public page
```

## The fan-out

One manifest, seven consumers. None of them may define anything the manifest
does not already say.

| Consumer | Reads | Why it matters |
|---|---|---|
| **Runtime** | `runtime.graph`, `primitives`, `limits`, `connectors` | Executes the thing |
| **In-app catalog** | `name`, `summary`, `category`, `tags`, `pricing` | Card + filters, generated |
| **Input form** | `runtime.inputs` | The form IS the JSON Schema — no second definition to drift |
| **Chat router** | `chat.intent`, `examples`, `notWhen`, `runtime.inputs` | Button-start and chat-start are one implementation |
| **Docs article** | `docs.*`, `runtime.inputs/outputs/limits/connectors`, `changelog` | Ships at merge; regenerates every version bump, so it cannot go stale |
| **Landing page** | `marketing.*`, `runtime.inputs`, harvested fixtures | Page cannot lie about the product; it reads from the same file |
| **Blog + changelog** | `marketing.problem`, `changelog` | Problem-first post; release notes stay in the changelog |

Three of those are public content surfaces with different readers and different
query intent. `SURFACES.md` is the rule set that keeps them from collapsing into
three copies of each other.

The payoff is that a Capability's page can never describe behaviour the runtime
does not have, because both are projections of one file.

## Two pipelines, deliberately decoupled

```
merge to main
  └─ ship.yml ────────────────► Capability live to users (flagged)
                            └─► DOCS article published/edited immediately
                                    │
                                    │  accumulates real runs
                                    ▼
Tuesday 09:00
  └─ promote.yml ── gate met? ──► generate page + post from REAL outputs
                                    └─► review PR ──► human merges ──► published
```

Docs are on the fast path deliberately. A user who has the Capability in their
dashboard today needs documentation today; the publish gate exists for public
pages competing for rankings, which is a different problem. See `SURFACES.md`.

Shipping is fast and automatic. Publishing waits until there is something true
to say. A page for a Capability nobody has successfully run does not get
written — which is both the honest position and the one that survives Google's
scaled content abuse policy, whose test is user value, not automation.

## What the landing page carries that a template cannot

Ranked by how hard they are to fake:

1. **A live run.** `pricing.freeTrialRuns: 1` — the visitor uses the thing on the
   page. No competitor page-farm can copy this cheaply.
2. **Real embedded output.** Harvested from opted-in production runs, scrubbed.
3. **Real usage stats.** Runs to date, median completion time.
4. **The real input schema.** "What you give it" rendered from `runtime.inputs`.
5. **Genuine internal links** to sibling capabilities via `seo.relatedCapabilities`.

`content-preflight.mjs` hard-fails any page scoring above 0.75 similarity to an
existing capability page. That check is what keeps page #300 from being page #12
with the nouns swapped.

## Order of build

1. `schemas/capability.schema.json` + `packages/runtime` + 5 primitives
2. `packages/evals` — before capability #2, not after capability #40
3. `ship.yml`
4. Three real Capabilities, hand-checked end to end
5. `packages/context` — the moat, and the reason your Blog Writer beats ChatGPT's
6. `packages/router` — chat-start
7. `tooling/gen` + `promote.yml` — the distribution flywheel

Steps 1–3 before Capability #1 feels slow and is not. Every week you ship without
the eval harness is a week of regressions you will find out about from customers.

## Known open questions

- **Credit packaging is reasoned, not measured.** The meter, margin floor, and CI
  checks are settled (`PRICING.md`); the plan allowances and `creditValueUsd` are
  placeholders until there is real utilisation data. Agency sub-accounts with
  separate credit pools are not modelled at all.
- **Router precision at scale.** Utterance-matching degrades as the registry
  grows. `run-router-evals --against=all` will catch the decay; the fix (likely
  retrieval over `chat.intent` plus a reranker) should be planned before ~150
  capabilities, not discovered at 400.
- **Fixture consent.** Harvesting real outputs requires an explicit opt-in in the
  account settings and a scrubbing standard you can defend. Get the legal shape
  right before the first harvest, not after.
- **Deprecation.** At thousands of Capabilities, retirement is routine. The
  schema has the field; you still need the customer-comms policy.
