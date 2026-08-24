# Citeseen

Business capabilities as data. One manifest per Capability, fanning out to the
runtime, the dashboard, the chat router, the marketing page, and the changelog.

Read `HANDOFF.md` first — it has the kickoff prompt and the current state of play. Then `CLAUDE.md` — it carries the rules that keep this repo shippable
weekly. Then `ARCHITECTURE.md` for the fan-out, and `ENVIRONMENTS.md` for
deploys.

## Push to GitHub

The repo is already initialised with two commits. Create the remote and push:

```bash
gh repo create citeseen/citeseen --private --source=. --remote=origin --push
# or, without gh:
#   git remote add origin git@github.com:citeseen/citeseen.git
#   git push -u origin main

git branch staging && git push -u origin staging
```

Then set branch protection on `main`: require `validate`, `evals`, and one
approval. Add a separate rule on `apps/marketing/content/**` requiring the
`content-review` label — that is what makes the human publish gate real rather
than aspirational.

## Vercel

Two projects, same repo:

| Project | Root Directory | Production branch |
|---|---|---|
| `citeseen-app` | `apps/web` | `main` |
| `citeseen-marketing` | `apps/marketing` | `main` |

Add `staging` as a second protected branch in both so it gets a stable domain.
Turn on Deployment Protection (Standard) for `citeseen-marketing` so preview and
staging copies of the site are never crawlable. Details and the reasoning in
`ENVIRONMENTS.md`.

## Local

```bash
npm install
node tooling/ci/invariants.mjs        # cross-manifest checks, works today
npx ajv validate -s schemas/capability.schema.json \
  -d capabilities/*/manifest.yaml --spec=draft2020 --strict=true
```

## State of things

Working:

- `schemas/capability.schema.json` — validated, negative-tested
- `capabilities/instagram-static-ads` — reference manifest, passes
- `tooling/ci/invariants.mjs` — all ten cross-manifest checks
- `tooling/ci/detect-changed.mjs` — matrix fan-out for CI

Skeleton, contracts defined in the workflows and `CLAUDE.md`:

- `packages/runtime/src/engine.ts` — Inngest executor, needs `types`, `refs`,
  `cost`, and the primitive registry
- the remaining `tooling/ci/*.mjs` scripts — each exits 1 with its name

Build order is at the bottom of `ARCHITECTURE.md`. The short version: runtime
and five primitives, then the eval harness, then three real capabilities — one
of which must be an executing capability with `receipts: true`, so the runtime
is forced to handle credentials, side effects, and partial failure before those
assumptions harden.
