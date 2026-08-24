# Three surfaces per Capability

Every Capability produces three pieces of content. They are generated from one
manifest, which means without deliberate separation they converge into three
near-copies of each other — the exact failure that makes auto-generated content
worthless and, at scale, penalised.

So each surface has a different reader, a different job, and a different query
intent. If you cannot say which of the three a sentence belongs to, it is
written wrong.

| | **Docs** | **Landing page** | **Blog post** |
|---|---|---|---|
| Where | `docs.citeseen.ai/<slug>` | `citeseen.ai/capabilities/<id>` | `citeseen.ai/blog/<id>-...` |
| Reader | Already has it, is using it now | Doesn't have Citeseen | Has the problem, isn't shopping |
| Job | Make it work | Make them try it | Make them recognise the problem |
| Intent | How-to / troubleshooting | Tool / commercial | Informational |
| Query shape | "how many ad variants should you test" | "instagram static ad maker" | "why my instagram ads aren't learning" |
| Persuasion | None | All of it | Implicit |
| Ships | **At merge** | After the publish gate | After the publish gate |
| Lifecycle | **Edited on every version bump** | Published once, rarely touched | Published once, never touched |

## Docs ship at merge. Marketing waits.

This is the one asymmetry worth being deliberate about.

The landing page and blog post wait for `publishGate` — 25 real runs across 3
accounts — because they are public, competing for rankings, and a page written
before the substance exists is thin by definition.

Docs are the opposite case. The moment `ship.yml` merges, the Capability is in
someone's dashboard. Making the first twenty-five users work without
documentation to satisfy a rule designed for a different problem gets the
reasoning backwards. Docs are for people who already have the thing.

Practically: `ship.yml` generates docs, `promote.yml` generates marketing.

## Docs are edited, not published

The other two surfaces are written once. Docs track `version` for the life of
the Capability:

- **PATCH** — regenerate silently. Nothing user-visible changed.
- **MINOR** — regenerate, append the changelog entry, no review needed.
- **MAJOR** — regenerate, **require human review**, and write a migration note.
  `docs.reviewOnMajor` is `const: true` in the schema for this reason. A MAJOR
  bump means the input or output contract changed; silently rewriting the page
  under a customer who built a process on the old behaviour is worse than
  having no docs at all.

Because `inputs`, `outputs`, `connectors`, and `limits` sections are generated
from the manifest, the docs cannot drift from what the runtime actually does.
That is the whole reason docs live in this repo rather than in a separate CMS —
in a CMS they go stale by week three and nobody notices until a customer does.

## The part a generator cannot write

`docs.handwritten` splices an `.mdx` file into the generated article. Use it for:

- when **not** to use this capability
- what it deliberately does not do, and which capability does
- how to get better output — the judgement a user only learns by failing twice
- anything you have had to explain twice in support

`docs.failureModes` is the highest-leverage field in the whole manifest.
Symptom, cause, resolution. Almost no product documents this, and it deflects
more support tickets than every other section combined. Add an entry every time
a user hits something confusing — that is the ratchet that makes docs improve
rather than rot.

## Keyword separation is enforced, not hoped for

`marketing.seo.targetQuery` and `docs.seo.targetQuery` are checked for
uniqueness **across every surface of every capability**, not within their own
type. Two of your own pages chasing one query is self-cannibalisation, and with
three surfaces per capability you generate the opportunity three times as fast.

The rule of thumb: if the query contains "how", "why", "when", or "what is", it
belongs to docs. If it names a tool, a category, or a job title, it belongs to
the landing page. If it describes a frustration, it belongs to the blog post.

`content-preflight.mjs` also runs pairwise similarity across all three surfaces
of the same capability. Above 0.75 between any two, it fails — you have written
the same page twice with different headings.

## On the subdomain

You've chosen `docs.citeseen.ai`, which is the right call operationally: docs
want a different framework, a different deploy cadence, and a search index of
their own.

The honest tradeoff, since it matters more for you than for most: Google treats
a subdomain as more independent from the root domain than a subfolder
(`citeseen.ai/docs`), so authority consolidates less. On an established domain
this is a rounding error. On a brand-new domain with no authority, where docs
will be your highest-volume page type for the first year, the subfolder argument
is stronger than usual.

If you want the operational separation without the authority split, a reverse
proxy at `citeseen.ai/docs` pointing to the docs app gives you both — one more
piece of infrastructure, and it can be retrofitted later without changing the
manifests, since `docs.slug` is a path, not a URL. Not urgent. Worth deciding
before you have 200 docs pages and a migration on your hands.
