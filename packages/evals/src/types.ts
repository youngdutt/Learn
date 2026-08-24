/** Golden-case format (one YAML file per case in the capability's evals dir). */
export interface EvalCase {
  name: string;
  inputs: Record<string, unknown>;
  checks: CheckSpec[];
}

export type CheckSpec = SchemaCheck | AssertionCheck | RubricCheck;

export interface SchemaCheck {
  grader: "schema";
  /** Dot-path into the run result (e.g. artifacts.copy_variants). */
  target: string;
  /** JSON Schema path relative to the capability dir. */
  schemaFile: string;
  /** Validate each element of an array target instead of the whole value. */
  each?: boolean;
}

export interface AssertionCheck {
  grader: "assertion";
  assert: Assertion[];
}

export interface Assertion {
  /** Dot-path into {inputs, artifacts, costUnits}. */
  path: string;
  exists?: boolean;
  equals?: unknown;
  lengthEquals?: unknown;
  lengthGte?: unknown;
  gte?: unknown;
  lte?: unknown;
}

export interface RubricCheck {
  grader: "rubric";
  target: string;
  rubric: string;
}

export interface GraderResult {
  grader: string;
  target?: string;
  passed: boolean;
  /** True when the grader could not run honestly (rubric in model-stub mode). */
  skipped?: boolean;
  detail?: string;
}

export interface CaseResult {
  name: string;
  passed: boolean;
  error?: string;
  durationMs: number;
  costUnits: number;
  /** The billable quantity for this run per pricing.meter.counts. */
  billableUnits: number | null;
  /** Internal cost units per billable unit — feeds pricing.cost.*UnitCost. */
  unitCost: number | null;
  costPerStep: Record<string, number>;
  /** Every step invocation (fan-out elements individually), with duration and outcome. */
  stepTimings: { id: string; ms: number; ok: boolean; error?: string }[];
  graders: GraderResult[];
}

export interface EvalReport {
  capability: string;
  version: string;
  mode: "real" | "model-stub";
  generatedAt: string;
  minPassRate: number;
  passRate: number;
  passed: boolean;
  skippedGraders: number;
  cases: CaseResult[];
  cost: {
    totalUnits: number;
    medianUnitCost: number | null;
    p95UnitCost: number | null;
  };
}
