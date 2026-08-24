/**
 * The primitive registry — the scarce resource (target 20-30, ever).
 *
 * Names here must match taxonomy/primitives.yaml; invariants.mjs checks that
 * manifests only reference registered, non-deprecated primitives, and the
 * engine enforces each manifest's own allowlist at execution.
 */
import { contextLoad } from "./context-load.js";
import { llmStructured } from "./llm-structured.js";
import { imageGenerate } from "./image-generate.js";
import { imageCompose } from "./image-compose.js";
import { imageInspect } from "./image-inspect.js";
import { exportCsv } from "./export-csv.js";
import { UnknownPrimitiveError, type Primitive } from "./types.js";

const registry = new Map<string, Primitive>(
  [contextLoad, llmStructured, imageGenerate, imageCompose, imageInspect, exportCsv].map(
    (p) => [p.name, p],
  ),
);

export function getPrimitive(name: string): Primitive {
  const primitive = registry.get(name);
  if (!primitive) throw new UnknownPrimitiveError(name);
  return primitive;
}

export function listPrimitives(): string[] {
  return [...registry.keys()];
}

export type { Primitive, PrimitiveContext, Backoff } from "./types.js";
export {
  PrimitiveError,
  UnknownPrimitiveError,
  InvalidArgsError,
  ModelCredentialsError,
  SchemaValidationError,
  TemplateNotFoundError,
  ContextStoreError,
} from "./types.js";
export { structuredCall, stubMode, resolveTier, tokensToCostUnits, validateAgainstSchema } from "./model-client.js";
export { repoRoot } from "./root.js";
