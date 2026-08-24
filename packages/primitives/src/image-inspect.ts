/**
 * image.inspect — programmatic QA on rendered images.
 *
 * STUB behind the real interface. The output shape is the contract the ref
 * language selects over (e.g. ${steps.qa.output[?passed].image}):
 *
 *   args: checks (names), onFail
 *   ctx.item: one image.compose output
 *   returns: { passed, checks: {name: "pass"|"fail"}, image: <the inspected item> }
 *
 * The stub passes everything; a real backend fills `checks` from actual
 * analysis and honours onFail ("regenerate_once" re-runs upstream — that wiring
 * arrives with the real implementation, not the stub).
 */
import { InvalidArgsError, type Primitive, type PrimitiveContext } from "./types.js";

/** Stubbed per-image inspection cost, in internal cost units. */
const STUB_COST_PER_INSPECT = 0.005;

export const imageInspect: Primitive = {
  name: "image.inspect",
  async execute(args: Record<string, unknown>, ctx: PrimitiveContext): Promise<unknown> {
    const checks = args["checks"];
    if (!Array.isArray(checks) || checks.length === 0) {
      throw new InvalidArgsError("image.inspect", "`checks` must be a non-empty array");
    }
    const item = ctx.item as Record<string, unknown> | undefined;
    const imageCount = Array.isArray(item?.["images"]) ? (item["images"] as unknown[]).length : 1;
    ctx.onCost(STUB_COST_PER_INSPECT * imageCount);
    return {
      passed: true,
      checks: Object.fromEntries((checks as string[]).map((c) => [c, "pass"])),
      image: ctx.item ?? null,
    };
  },
};
