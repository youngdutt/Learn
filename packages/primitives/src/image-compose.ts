/**
 * image.compose — layout, overlay, logo placement, safe-area handling.
 *
 * STUB behind the real interface. Safe-area profiles are DATA, loaded by name
 * from templates/safe-areas/<name>.yaml — the primitive knows how to apply any
 * profile and never knows which platforms exist.
 *
 *   args: overlayCopy (array, aligned with the fan by index), logo, safeArea
 *   ctx.item: one image.generate output (array of rendered placements)
 *   returns: { images: [...], copy }
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse as parseYaml } from "yaml";
import { repoRoot } from "./root.js";
import { InvalidArgsError, TemplateNotFoundError, type Primitive, type PrimitiveContext } from "./types.js";

/** Stubbed cost of compositing one image, in internal cost units. */
const STUB_COST_PER_COMPOSE = 0.01;

interface SafeAreaProfile {
  name: string;
  placements: Record<string, { top: number; bottom: number; left: number; right: number }>;
}

function loadSafeArea(name: string): SafeAreaProfile {
  const path = join(repoRoot(), "templates", "safe-areas", `${name}.yaml`);
  if (!existsSync(path)) throw new TemplateNotFoundError("safe-area", name, path);
  return parseYaml(readFileSync(path, "utf8")) as SafeAreaProfile;
}

export const imageCompose: Primitive = {
  name: "image.compose",
  async execute(args: Record<string, unknown>, ctx: PrimitiveContext): Promise<unknown> {
    const rendered = ctx.item;
    if (!Array.isArray(rendered)) {
      throw new InvalidArgsError("image.compose", "expects to fan over image.generate outputs");
    }
    const safeAreaName = typeof args["safeArea"] === "string" ? (args["safeArea"] as string) : null;
    const profile = safeAreaName ? loadSafeArea(safeAreaName) : null;
    const overlays = Array.isArray(args["overlayCopy"]) ? (args["overlayCopy"] as unknown[]) : [];
    const copy = overlays[ctx.itemIndex ?? 0] ?? null;

    const images = (rendered as Record<string, unknown>[]).map((img) => {
      ctx.onCost(STUB_COST_PER_COMPOSE);
      const placement = String(img["placement"]);
      return {
        placement,
        width: img["width"],
        height: img["height"],
        url: String(img["url"]).replace("fixture://render/", "fixture://composed/"),
        safeArea: profile ? { profile: profile.name, margins: profile.placements[placement] ?? null } : null,
        logoApplied: args["logo"] != null,
        overlayApplied: copy !== null,
      };
    });
    return { images, copy };
  },
};
