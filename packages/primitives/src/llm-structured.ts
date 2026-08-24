/**
 * llm.structured — schema-constrained model call.
 *
 * args:
 *   model  (required) tier name, resolved via models.config.yaml
 *   schema (required) path to a JSON Schema, relative to the capability dir
 *   instruction (required) what to do
 *   ...rest      any other resolved args become the call's context payload
 *
 * The fanned-over item (when the step has forEach) is presented to the model
 * as the subject of the instruction.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { repoRoot } from "./root.js";
import { structuredCall } from "./model-client.js";
import { withRetry } from "./retry.js";
import { InvalidArgsError, type Primitive, type PrimitiveContext } from "./types.js";

export const llmStructured: Primitive = {
  name: "llm.structured",
  async execute(args: Record<string, unknown>, ctx: PrimitiveContext): Promise<unknown> {
    const { model, schema, instruction, ...rest } = args;
    if (typeof model !== "string") throw new InvalidArgsError("llm.structured", "`model` (tier name) is required");
    if (typeof schema !== "string") throw new InvalidArgsError("llm.structured", "`schema` (path) is required");
    if (typeof instruction !== "string") throw new InvalidArgsError("llm.structured", "`instruction` is required");

    const schemaPath = join(repoRoot(), "capabilities", ctx.capabilityId, schema);
    const schemaDoc = JSON.parse(readFileSync(schemaPath, "utf8")) as Record<string, unknown>;

    const sections: string[] = [instruction];
    const payload = Object.entries(rest).filter(([, v]) => v !== undefined && v !== null);
    if (payload.length > 0) {
      sections.push(`Context:\n${JSON.stringify(Object.fromEntries(payload), null, 2)}`);
    }
    if (ctx.item !== undefined) {
      sections.push(`The subject of this task:\n${JSON.stringify(ctx.item, null, 2)}`);
    }
    const prompt = sections.join("\n\n");

    const result = await withRetry(ctx.attempts, ctx.backoff, async () => {
      const r = await structuredCall({ tier: model, schema: schemaDoc, prompt });
      ctx.onCost(r.costUnits);
      return r;
    });
    return result.output;
  },
};
