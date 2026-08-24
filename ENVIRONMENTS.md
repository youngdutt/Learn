# Environments

Three Vercel projects from one repo, three tiers each, plus an Inngest branch
environment that follows the git branch automatically.

## The tiers

| Tier | Branch | App | Marketing | Docs | Inngest env | Data |
|---|---|---|---|---|---|---|
| **Production** | `main` | `app.citeseen.ai` | `citeseen.ai` | `docs.citeseen.ai` | `production` | prod |
| **Staging** | `staging` | `staging.app.citeseen.ai` | `staging.citeseen.ai` | `staging.docs.citeseen.ai` | `staging` | staging (seeded) |
| **Preview** | every PR | auto Vercel URL | auto Vercel URL | auto Vercel URL | branch env, auto | staging (read) |

Staging is a long-lived branch you can point people at. Previews are ephemeral
and exist per PR. You want both: staging for "show me the app", previews for
"is this specific change right".

## Vercel: three projects, one repo

Create three projects against the same GitHub repo.

| | `citeseen-app` | `citeseen-marketing` | `citeseen-docs` |
|---|---|---|---|
| Root Directory | `apps/web` | `apps/marketing` | `apps/docs` |
| Production Branch | `main` | `main` | `main` |
| Domain | `app.citeseen.ai` | `citeseen.ai` | `docs.citeseen.ai` |
| Ignored Build Step | see below | see below | see below |

The docs project rebuilds most often — `ship.yml` commits a regenerated article
on every capability version bump, including PATCH. `turbo-ignore` keeps that
from dragging the app and marketing builds along with it.

All three projects otherwise build on every push, including to each other's
directories. The Ignored Build Step in each `vercel.json` runs
`npx turbo-ignore` so a marketing copy change doesn't rebuild and redeploy the
app or the docs, and so on. At weekly capability cadence you will be pushing often —
without this you pay for and wait on double builds forever.

Add `staging` as a second production-like branch in all three projects so each
gets a stable domain rather than a rotating preview URL.

## Inngest follows the branch for free

Branch environments are created on demand and the SDK detects Vercel
automatically via `VERCEL_GIT_COMMIT_REF`. All branch environments share the
same event and signing keys, so the same env vars work across every preview:

```
INNGEST_EVENT_KEY=...     # same value in all Vercel environments
INNGEST_SIGNING_KEY=...   # same value in all Vercel environments
```

Override only where you want to pin:

```
# Vercel project → Settings → Environment Variables
Production:  INNGEST_ENV=production
Preview:     (unset — SDK uses VERCEL_GIT_COMMIT_REF, so each PR is isolated)
```

The practical effect: open a PR that changes a capability manifest, and that
PR's preview deploy runs its capability graphs in its own Inngest environment
against its own event stream. You can watch a real run of the changed
capability without touching production traffic.

## The marketing site and docs must be noindex outside production

This is the one that will bite you if it's missed, and it is an SEO problem,
not a config nicety. A staging or preview copy of `citeseen.ai` or
`docs.citeseen.ai` that Google can crawl is duplicate content competing with the
real pages — and with three pages per capability, it duplicates three times as
fast as you ship.

Apply all three layers to **both** the marketing and docs projects:

1. **Vercel Deployment Protection**, set to *Standard Protection* — covers
   preview and staging, leaves production open.
2. **`X-Robots-Tag: noindex` header** on every non-production deploy, wired in
   `apps/marketing/vercel.json` and `apps/docs/vercel.json` off `VERCEL_ENV`.
   Belt and braces, because protection can be toggled off by accident.
3. **`robots.txt` disallow-all** generated whenever `VERCEL_ENV !== 'production'`.

Verify after first deploy — both hosts:

```bash
curl -sI https://staging.citeseen.ai      | grep -i x-robots-tag
curl -sI https://staging.docs.citeseen.ai | grep -i x-robots-tag
```

Put that check in the launch checklist, not in your memory.

## Why previews matter more here than on a normal product

`promote.yml` opens a PR containing a generated landing page and blog post. That
PR gets a Vercel preview URL. **The preview is the review surface** — the human
gate reads the rendered page, not an mdx diff. A generated page can be
syntactically perfect and still read like a template with the nouns swapped, and
you can only see that rendered.

So `open-content-pr.mjs` should post the preview URL as a comment on the PR once
Vercel reports the deploy ready, and the review checklist in the PR body should
be about the page as published:

- Does the embedded fixture actually look like good output?
- Does the live demo run?
- Does this read like a different page from the last three we shipped?
- Any claim on this page we cannot substantiate?

That last one matters legally as much as it does for SEO.

## Data

Do not point staging at production. Capability runs harvest and store customer
output; a staging bug that writes to prod fixtures is a privacy incident, not a
rollback.

- Separate database per tier. Preview deploys read staging, and write to a
  per-branch schema that is dropped when the branch is deleted.
- Staging is seeded from committed, scrubbed fixtures — the same ones the
  marketing pages use. One seed script, two consumers.
- No production connector credentials in staging. Ever. Use sandbox accounts
  for Meta, Google, and anything else that can spend money or post publicly.
  An `external_action` capability firing from staging against a real account is
  the worst-case failure mode in this whole design.

## Secrets

`GITHUB_TOKEN` is provided by Actions. Everything else goes in repo secrets and
Vercel env vars:

```
MODEL_KEYS            # CI eval runs
REGISTRY_TOKEN        # publish-manifest.mjs → runtime registry
TELEMETRY_TOKEN       # check-publish-gates.mjs, harvest-fixtures.mjs
INNGEST_EVENT_KEY
INNGEST_SIGNING_KEY
DATABASE_URL          # per environment
```

`TELEMETRY_TOKEN` should be read-only and scoped to aggregate run metrics. The
gate check needs counts and success rates, not customer data.
