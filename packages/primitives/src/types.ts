/**
 * The primitive contract. Everything the engine hands a primitive is here —
 * a primitive never sees the manifest, the graph, or any capability's name.
 * Failure modes are typed, not thrown strings (CLAUDE.md, definition of done).
 */

export type Backoff = "none" | "linear" | "exponential";

export interface PrimitiveContext {
  accountId: string;
  capabilityId: string;
  /** Retry budget declared on the graph step; primitives honour it internally. */
  attempts: number;
  backoff: Backoff;
  /** Report internal cost units as they are incurred; the engine's ledger enforces the budget. */
  onCost: (units: number) => void;
  /** The element this invocation is fanned over, when the step has forEach. */
  item?: unknown;
  /** Index of `item` within the fanned array — pairs parallel step outputs by position. */
  itemIndex?: number;
}

export interface Primitive {
  name: string;
  execute(args: Record<string, unknown>, ctx: PrimitiveContext): Promise<unknown>;
}

/** Base class: every primitive failure carries a stable machine-readable code. */
export class PrimitiveError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = new.target.name;
    this.code = code;
  }
}

export class UnknownPrimitiveError extends PrimitiveError {
  constructor(name: string) {
    super("unknown_primitive", `no primitive registered under "${name}"`);
  }
}

export class InvalidArgsError extends PrimitiveError {
  constructor(primitive: string, detail: string) {
    super("invalid_args", `${primitive}: ${detail}`);
  }
}

export class ModelCredentialsError extends PrimitiveError {
  constructor() {
    super(
      "model_credentials_missing",
      "no model credentials: set ANTHROPIC_API_KEY (or MODEL_KEYS in CI), " +
        "or set CITESEEN_MODEL_STUB=1 for a deterministic offline stub",
    );
  }
}

export class SchemaValidationError extends PrimitiveError {
  readonly errors: string[];
  constructor(primitive: string, errors: string[]) {
    super("schema_validation_failed", `${primitive}: model output failed schema validation`);
    this.errors = errors;
  }
}

export class TemplateNotFoundError extends PrimitiveError {
  constructor(kind: string, name: string, lookedIn: string) {
    super("template_not_found", `no ${kind} template "${name}" (looked in ${lookedIn})`);
  }
}

export class ContextStoreError extends PrimitiveError {
  constructor(detail: string) {
    super("context_store", detail);
  }
}
