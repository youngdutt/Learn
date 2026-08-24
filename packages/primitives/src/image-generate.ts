/**
 * image.generate — text-to-image with brand-kit conditioning.
 *
 * STUB behind the real interface (HANDOFF: image generation is deliberately
 * not real in session 1). The contract below is the real one:
 *
 *   args: placements (aspect strings like "4:5"), brandKit, productImagery
 *   ctx.item: the creative concept being rendered (fanned over)
 *   returns: [{ placement, width, height, url, brandApplied }]
 *
 * A real backend replaces makeAsset() only. Costs are reported per rendered
 * placement so budget enforcement and per-step cost telemetry stay realistic.
 */
import { InvalidArgsError, type Primitive, type PrimitiveContext } from "./types.js";

/** Stubbed estimate of one rendered placement's cost, in internal cost units. */
const STUB_COST_PER_IMAGE = 0.08;

const BASE_WIDTH = 1080;

function dims(placement: string): { width: number; height: number } {
  const m = /^(\d+):(\d+)$/.exec(placement);
  if (!m) throw new InvalidArgsError("image.generate", `placement "${placement}" is not W:H`);
  const w = Number(m[1]);
  const h = Number(m[2]);
  return { width: BASE_WIDTH, height: Math.round((BASE_WIDTH * h) / w) };
}

function slug(value: unknown, fallback: string): string {
  const text =
    typeof value === "object" && value !== null
      ? String((value as Record<string, unknown>)["name"] ?? fallback)
      : String(value ?? fallback);
  return text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48) || fallback;
}

export const imageGenerate: Primitive = {
  name: "image.generate",
  async execute(args: Record<string, unknown>, ctx: PrimitiveContext): Promise<unknown> {
    const placements = args["placements"];
    if (!Array.isArray(placements) || placements.length === 0) {
      throw new InvalidArgsError("image.generate", "`placements` must be a non-empty array");
    }
    const concept = slug(ctx.item, `item-${ctx.itemIndex ?? 0}`);
    const images = (placements as string[]).map((placement) => {
      const { width, height } = dims(placement);
      ctx.onCost(STUB_COST_PER_IMAGE);
      return {
        placement,
        width,
        height,
        url: `fixture://render/${ctx.capabilityId}/${concept}/${placement.replace(":", "x")}.png`,
        brandApplied: args["brandKit"] != null,
      };
    });
    return images;
  },
};
