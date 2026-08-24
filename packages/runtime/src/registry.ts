/**
 * Manifest loading + validation. Every manifest is validated against
 * schemas/capability.schema.json before anything trusts the TypeScript types.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Ajv2020, type ValidateFunction } from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { parse as parseYaml } from "yaml";
import { repoRoot } from "@citeseen/primitives";
import { ManifestValidationError, type CapabilityManifest } from "./types.js";

let validator: ValidateFunction | null = null;

function getValidator(root: string): ValidateFunction {
  if (!validator) {
    const ajv = new Ajv2020({ allErrors: true, strict: false });
    addFormats(ajv);
    const schema = JSON.parse(
      readFileSync(join(root, "schemas", "capability.schema.json"), "utf8"),
    ) as Record<string, unknown>;
    validator = ajv.compile(schema);
  }
  return validator;
}

export function loadManifest(idOrPath: string, root: string = repoRoot()): CapabilityManifest {
  const path = idOrPath.endsWith(".yaml")
    ? idOrPath
    : join(root, "capabilities", idOrPath, "manifest.yaml");
  if (!existsSync(path)) {
    throw new ManifestValidationError(path, ["manifest file does not exist"]);
  }
  const doc = parseYaml(readFileSync(path, "utf8")) as unknown;
  const validate = getValidator(root);
  if (!validate(doc)) {
    const errors = (validate.errors ?? []).map(
      (e) => `${e.instancePath || "/"} ${e.message ?? ""}`,
    );
    throw new ManifestValidationError(path, errors);
  }
  return doc as CapabilityManifest;
}

export function loadRegistry(root: string = repoRoot()): CapabilityManifest[] {
  const capDir = join(root, "capabilities");
  return readdirSync(capDir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(join(capDir, d.name, "manifest.yaml")))
    .map((d) => loadManifest(d.name, root));
}
