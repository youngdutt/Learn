/**
 * The per-run cost ledger. Primitives report units through onCost; the engine
 * checks the manifest's hard ceiling between steps. Per-step attribution is
 * the telemetry PRICING.md requires — it is what keeps expectedUnitCost and
 * p95UnitCost honest as prompts and models change, so evals read it from here
 * rather than computing a second copy.
 */
import { CostBudgetExceededError } from "./types.js";

export class CostLedger {
  private readonly budget: number;
  private readonly entries = new Map<string, number>();

  constructor(maxCostUnits: number) {
    this.budget = maxCostUnits;
  }

  add(stepId: string, units: number): void {
    if (!Number.isFinite(units) || units < 0) return;
    this.entries.set(stepId, (this.entries.get(stepId) ?? 0) + units);
  }

  total(): number {
    let sum = 0;
    for (const units of this.entries.values()) sum += units;
    return sum;
  }

  perStep(): Record<string, number> {
    return Object.fromEntries(this.entries);
  }

  assertWithinBudget(capabilityId: string, stepId: string): void {
    const spent = this.total();
    if (spent > this.budget) {
      throw new CostBudgetExceededError(capabilityId, stepId, spent, this.budget);
    }
  }
}
