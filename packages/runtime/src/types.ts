/**
 * TypeScript mirror of schemas/capability.schema.json.
 *
 * The JSON Schema is the source of truth — registry.ts validates every
 * manifest against it before these types are trusted. Types here exist so the
 * engine and tooling get compile-time safety, not to define the contract.
 */

export type Backoff = "none" | "linear" | "exponential";

export interface RetrySpec {
  maxAttempts?: number;
  backoff?: Backoff;
}

export interface GraphStep {
  id: string;
  primitive: string;
  with?: Record<string, unknown>;
  when?: string;
  forEach?: string;
  retry?: RetrySpec;
}

export type ArtifactKind =
  | "markdown"
  | "html"
  | "image"
  | "video"
  | "csv"
  | "json"
  | "pdf"
  | "url"
  | "external_action";

export interface ArtifactSpec {
  key: string;
  kind: ArtifactKind;
  label?: string;
  embeddable?: boolean;
  /** Ref expression selecting this artifact's value from the run (e.g. ${steps.qa.output[?passed].image}). */
  from?: string;
}

export interface RuntimeLimits {
  timeoutSeconds: number;
  maxCostUnits: number;
  maxConcurrency?: number;
}

export interface ConnectorSpec {
  provider: string;
  scopes: string[];
  optional?: boolean;
}

export interface RuntimeSection {
  inputs: {
    type: "object";
    properties: Record<string, unknown>;
    required?: string[];
  };
  outputs: {
    artifacts: ArtifactSpec[];
    receipts?: boolean;
  };
  graph: GraphStep[];
  primitives: string[];
  connectors?: ConnectorSpec[];
  context?: string[];
  limits: RuntimeLimits;
}

export interface ChangelogEntry {
  version: string;
  date: string;
  change: string;
  breaking?: boolean;
}

export interface CapabilityManifest {
  apiVersion: "citeseen.ai/v1";
  id: string;
  name: string;
  version: string;
  status: "draft" | "alpha" | "beta" | "ga" | "deprecated";
  category: string;
  tags?: string[];
  owner: string;
  summary: string;
  runtime: RuntimeSection;
  chat: {
    invocable: boolean;
    intent: string;
    examples?: string[];
    notWhen?: string[];
    confirmBeforeRun?: boolean;
  };
  quality: {
    evals: { path: string; minPassRate: number; graders?: string[] };
    slo: { successRate: number; p95Seconds?: number };
  };
  pricing: Record<string, unknown>;
  docs: Record<string, unknown>;
  marketing: Record<string, unknown>;
  changelog?: ChangelogEntry[];
  deprecation?: Record<string, unknown>;
}

/** Typed runtime failures — never thrown strings. */
export class RuntimeError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = new.target.name;
    this.code = code;
  }
}

export class RefResolutionError extends RuntimeError {
  constructor(ref: string, detail: string) {
    super("ref_resolution", `cannot resolve \${${ref}}: ${detail}`);
  }
}

export class CostBudgetExceededError extends RuntimeError {
  readonly capabilityId: string;
  readonly stepId: string;
  readonly spent: number;
  readonly budget: number;
  constructor(capabilityId: string, stepId: string, spent: number, budget: number) {
    super(
      "cost_budget_exceeded",
      `${capabilityId}: cost budget exceeded after step "${stepId}" ` +
        `(${spent.toFixed(3)} of ${budget} units) — run aborted before the next step`,
    );
    this.capabilityId = capabilityId;
    this.stepId = stepId;
    this.spent = spent;
    this.budget = budget;
  }
}

export class ManifestValidationError extends RuntimeError {
  readonly errors: string[];
  constructor(path: string, errors: string[]) {
    super("manifest_invalid", `${path} fails capability.schema.json:\n  ${errors.join("\n  ")}`);
    this.errors = errors;
  }
}
