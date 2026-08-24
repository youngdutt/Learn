# Credits, metering, and margin

The decision this document settles: **`per_output_item` was ambiguous and is gone.**
Six variants across two placements is six items or twelve depending on who you ask,
and that is a 2× pricing error hiding in a word. Every capability now declares the
billable quantity by name.

## What a customer is billed for

```yaml
pricing:
  meter:
    counts: variantCount     # 'run' | an input property name | artifact:<key>
    unit: variant            # the noun the customer sees, written once
    includedPerUnit: { placements: 2 }
    overagePerExtra: { placements: 4 }
  creditsPerUnit: 12
  minimumCredits: 12
```

**Bill on the unit of value, not the unit of work.** For Instagram Static Ads that's
the variant, not the rendered image. The customer wants six ads; that each renders at
two aspect ratios is a format detail. Billing per image would tax exactly the
behaviour you want — running feed *and* story — and "12 credits an ad" is quotable in
a way "12 credits per rendered placement" never will be.

That choice costs you something, and the manifest is where you say so: a third
placement is real spend, so it's bundled (two included) with a declared overage.

`minimumCredits` exists because `load_context` and `pick_angles` run whether the
customer asks for one variant or twelve. Without a floor, a one-variant run is served
at a loss every time.

## What it actually costs us

```yaml
  cost:
    expectedUnitCost: 0.38
    p95UnitCost: 0.62
    scalesWith: [variantCount, placements, run]
    marginFloor: 3.0
```

`meter.counts` is the axis you **sell** on. `cost.scalesWith` is the axis spend
**grows** on. Keeping them as two separate fields is the whole point of this design,
because the gap between them is where margin quietly inverts.

CI computes margin at **p95, not median**. Median cost is what you'd like to be true;
p95 is what the heavy accounts actually do, and heavy accounts are most of your bill.
The gap between `expectedUnitCost` and `p95UnitCost` is your retry exposure — for this
capability it's `render` retrying on timeout.

Populate both from real eval-run telemetry. `run-evals.mjs` records per-run cost for
exactly this reason; a guessed cost figure passes CI and teaches you nothing.

## What CI enforces

All five of these are live in `tooling/ci/invariants.mjs` and were negative-tested:

| Check | Fails when |
|---|---|
| Meter resolves | `meter.counts` isn't `run`, a real input property, or `artifact:<key>` |
| Margin floor | revenue ÷ p95 cost is below the floor — the error tells you the credits figure that would clear it |
| **Unpriced cost axis** | something in `cost.scalesWith` is billed by nothing |
| Bundle without overage | `includedPerUnit` declares a bundle with no `overagePerExtra` (warning) |
| Free demo uncapped | `proof.liveDemo` is true with no `freeTrial.dailyCostCeiling` |

The third is the one worth having. It's the check that would have caught the Instagram
mistake before it shipped: cost scaled with placements, nothing billed for placements,
and no other part of the system would ever have noticed.

## The free demo is a public endpoint with your model bill behind it

`proof.liveDemo` is what makes a capability landing page unfakeable. It is also an
unauthenticated POST that anyone on the internet can script. Four caps, all required
in practice:

```yaml
  freeTrial:
    runs: 1
    maxUnitsPerRun: 2      # the demo renders two variants, never twelve
    perIpPerDay: 2
    dailyCostCeiling: 40   # past this the page serves committed fixtures instead
```

The ceiling degrades rather than breaks: past it the page shows the harvested fixtures
it already has. The visitor still sees real output, you just stop paying for it.

## Packaging

In `pricing.config.yaml`, so CI can reason about it and one file changes all the maths:

| Plan | Monthly | Credits | Rollover |
|---|---|---|---|
| Starter | $49 | 6,000 | 1 month |
| Growth | $149 | 20,000 | 2 months |
| Agency | $449 | 70,000 | 3 months |

Top-ups: 5,000 for $59, 20,000 for $199.

Three decisions embedded there, each of which is a common way to get this wrong:

- **Rollover is capped, not unlimited and not zero.** Unlimited rollover turns credits
  into a liability that grows forever. Zero rollover makes a light month feel like
  theft and is the loudest complaint about credit pricing generally. A short window is
  the version most customers accept without thinking about it.
- **Top-ups are priced worse per credit than upgrading.** Get this backwards and nobody
  ever upgrades; your revenue stays lumpy and unforecastable.
- **Allowances target 60–70% median utilisation.** Above ~90% the plans are underpriced
  and you're absorbing the overage. Below ~40% customers notice they're paying for air
  and churn at renewal.

Set these from real usage once you have it. They're currently reasoned, not measured.

## Telemetry you must instrument on day one

`promote.yml` already depends on some of this, so it isn't optional and it isn't
something to retrofit. Per run, record:

- capability id and version
- account id, and whether the run was a free-trial run
- billable units computed, credits charged, overage applied
- **actual cost units consumed, per graph step** — this is what keeps
  `expectedUnitCost` and `p95UnitCost` honest as models and prompts change
- outcome, duration, retry count per step
- for free-trial runs: source IP hash, for the per-IP cap

Without per-step cost you can't tell a prompt change that doubled spend from a model
price move, and you will make the wrong fix.

## Open, deliberately

- **`creditValueUsd: 0.01` is a placeholder** that makes the arithmetic legible. The
  real figure comes from the plan economics once you know median utilisation.
- **No annual pricing yet.** Add it once churn tells you whether it's worth the
  discount.
- **Nothing here handles an agency reselling to its own clients** — sub-accounts with
  separate credit pools. If agencies turn out to be the ICP, this model needs a second
  tier of thinking, and it's easier to design in now than to retrofit around an
  existing billing integration.
