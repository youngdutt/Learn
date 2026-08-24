/**
 * One place that talks to models. Resolves tier names from models.config.yaml
 * (manifests never name model ids), converts token usage into internal cost
 * units via pricing.config.yaml's costUnitUsd, and validates structured output
 * against a JSON Schema with one corrective re-prompt on validation failure.
 *
 * CITESEEN_MODEL_STUB=1 swaps the API call for a deterministic schema-shaped
 * generator so the graph can execute offline. Stub output exercises shapes,
 * not intelligence — eval rubric graders must be skipped in stub mode.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import { Ajv2020 } from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { parse as parseYaml } from "yaml";
import { repoRoot } from "./root.js";
import { ModelCredentialsError, SchemaValidationError } from "./types.js";

interface ModelsConfig {
  tiers: Record<string, string>;
  models: Record<string, { inputUsdPerMTok: number; outputUsdPerMTok: number }>;
}

let modelsConfig: ModelsConfig | null = null;
let costUnitUsd: number | null = null;
let client: Anthropic | null = null;

const ajv = new Ajv2020({ allErrors: true, strict: false });
addFormats(ajv);

function loadModelsConfig(): ModelsConfig {
  if (!modelsConfig) {
    modelsConfig = parseYaml(
      readFileSync(join(repoRoot(), "models.config.yaml"), "utf8"),
    ) as ModelsConfig;
  }
  return modelsConfig;
}

function loadCostUnitUsd(): number {
  if (costUnitUsd === null) {
    const pricing = parseYaml(
      readFileSync(join(repoRoot(), "pricing.config.yaml"), "utf8"),
    ) as { costUnitUsd: number };
    costUnitUsd = pricing.costUnitUsd;
  }
  return costUnitUsd;
}

export function stubMode(): boolean {
  return process.env["CITESEEN_MODEL_STUB"] === "1";
}

export function resolveTier(tier: string): string {
  const cfg = loadModelsConfig();
  const model = cfg.tiers[tier] ?? (cfg.models[tier] ? tier : undefined);
  if (!model) {
    throw new Error(`unknown model tier "${tier}" — add it to models.config.yaml`);
  }
  return model;
}

/** Token usage -> internal cost units (pricing.config.yaml pins the unit's dollar value). */
export function tokensToCostUnits(model: string, inputTokens: number, outputTokens: number): number {
  const cfg = loadModelsConfig();
  const price = cfg.models[model];
  if (!price) throw new Error(`no pricing for model "${model}" in models.config.yaml`);
  const usd =
    (inputTokens / 1_000_000) * price.inputUsdPerMTok +
    (outputTokens / 1_000_000) * price.outputUsdPerMTok;
  return usd / loadCostUnitUsd();
}

function getClient(): Anthropic {
  if (!client) {
    // CI passes MODEL_KEYS; the SDK's own resolution handles ANTHROPIC_API_KEY et al.
    const modelKeys = process.env["MODEL_KEYS"];
    if (!process.env["ANTHROPIC_API_KEY"] && modelKeys) {
      let key = modelKeys;
      try {
        const parsed = JSON.parse(modelKeys) as Record<string, string>;
        key = parsed["anthropic"] ?? modelKeys;
      } catch {
        /* MODEL_KEYS is the bare key */
      }
      client = new Anthropic({ apiKey: key });
    } else {
      try {
        client = new Anthropic();
      } catch {
        throw new ModelCredentialsError();
      }
    }
  }
  return client;
}

export interface StructuredCallResult {
  output: unknown;
  costUnits: number;
  stubbed: boolean;
}

/**
 * Schema-constrained model call. `schema` must be a self-contained JSON Schema
 * object (structured outputs require additionalProperties:false and full
 * required lists — step schemas comply by convention).
 */
export async function structuredCall(opts: {
  tier: string;
  schema: Record<string, unknown>;
  prompt: string;
  maxTokens?: number;
}): Promise<StructuredCallResult> {
  const model = resolveTier(opts.tier);

  if (stubMode()) {
    const output = stubFromSchema(opts.schema, opts.prompt);
    // Estimate what the real call would have cost so budgets are still exercised.
    const inTok = Math.ceil(opts.prompt.length / 4);
    const outTok = Math.ceil(JSON.stringify(output).length / 4);
    return { output, costUnits: tokensToCostUnits(model, inTok, outTok), stubbed: true };
  }

  const validate = ajv.compile(opts.schema);
  const anthropic = getClient();
  let costUnits = 0;
  let messages: Anthropic.MessageParam[] = [{ role: "user", content: opts.prompt }];

  // One corrective re-prompt on validation failure (taxonomy: "Retries on
  // validation failure") — outer API-level retries belong to withRetry.
  for (let round = 1; round <= 2; round++) {
    const response = await anthropic.messages.create({
      model,
      max_tokens: opts.maxTokens ?? 16000,
      messages,
      output_config: { format: { type: "json_schema", schema: opts.schema } },
    } as Anthropic.MessageCreateParamsNonStreaming);
    costUnits += tokensToCostUnits(
      model,
      response.usage.input_tokens,
      response.usage.output_tokens,
    );
    const text = response.content.find(
      (b): b is Anthropic.TextBlock => b.type === "text",
    )?.text ?? "";
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = undefined;
    }
    if (parsed !== undefined && validate(parsed)) {
      return { output: parsed, costUnits, stubbed: false };
    }
    const errors = (validate.errors ?? []).map(
      (e) => `${e.instancePath || "/"} ${e.message ?? ""}`,
    );
    if (round === 2) throw new SchemaValidationError("llm.structured", errors);
    messages = [
      ...messages,
      { role: "assistant", content: text || "(unparseable)" },
      {
        role: "user",
        content:
          `That response failed schema validation: ${errors.join("; ") || "not valid JSON"}. ` +
          `Respond again with JSON that conforms exactly to the schema.`,
      },
    ];
  }
  throw new SchemaValidationError("llm.structured", ["unreachable"]);
}

/**
 * Deterministic schema-shaped output for offline runs. Array lengths follow the
 * first integer found in the prompt when one exists (an instruction like
 * "Propose 4 angles" yields 4 items) — a stub-only convenience so fan-out
 * steps fan over something realistic; it implies nothing about real behaviour.
 */
export function stubFromSchema(schema: Record<string, unknown>, prompt: string): unknown {
  const countMatch = /\b(\d{1,2})\b/.exec(prompt);
  const arrayLen = Math.min(Math.max(countMatch ? Number(countMatch[1]) : 1, 1), 24);
  let seq = 0;
  const gen = (s: Record<string, unknown>, depth: number): unknown => {
    const type = Array.isArray(s["type"]) ? (s["type"] as string[])[0] : s["type"];
    if (s["enum"]) return (s["enum"] as unknown[])[0];
    switch (type) {
      case "object": {
        const props = (s["properties"] ?? {}) as Record<string, Record<string, unknown>>;
        const out: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(props)) out[k] = gen(v, depth + 1);
        return out;
      }
      case "array": {
        const items = (s["items"] ?? { type: "string" }) as Record<string, unknown>;
        const min = typeof s["minItems"] === "number" ? (s["minItems"] as number) : 1;
        const max = typeof s["maxItems"] === "number" ? (s["maxItems"] as number) : 24;
        const n = depth === 1 ? Math.min(Math.max(arrayLen, min), max) : Math.max(min, 1);
        return Array.from({ length: n }, () => gen(items, depth + 1));
      }
      case "integer":
      case "number":
        return typeof s["minimum"] === "number" ? (s["minimum"] as number) : 1;
      case "boolean":
        return true;
      default:
        return `stub-${s["title"] ?? "text"}-${++seq}`;
    }
  };
  return gen(schema, 0);
}

/** Compile-and-validate helper shared with the evals schema grader. */
export function validateAgainstSchema(
  schema: Record<string, unknown>,
  data: unknown,
): { valid: boolean; errors: string[] } {
  const validate = ajv.compile(schema);
  const valid = validate(data) as boolean;
  return {
    valid,
    errors: (validate.errors ?? []).map((e) => `${e.instancePath || "/"} ${e.message ?? ""}`),
  };
}
