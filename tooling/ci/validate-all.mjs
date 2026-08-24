#!/usr/bin/env node
/**
 * Validates every manifest against schemas/capability.schema.json, then lints
 * the things the schema cannot see:
 *
 *   - every ${steps.<id>...} ref points at an EARLIER step in the graph
 *   - every ${inputs.<name>} ref points at a declared input property
 *   - ${item...} only appears inside a forEach step's args
 *   - every artifact either declares `from` or matches a step id
 *
 * `npm run validate`. Exit 1 on any error. (Cross-manifest invariants live in
 * invariants.mjs; this is the single-manifest structural pass.)
 */
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { Ajv2020 } from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { parse } from "yaml";

const ROOT = new URL("../../", import.meta.url).pathname;
const errors = [];
const fail = (id, msg) => errors.push(`${id}: ${msg}`);

const ajv = new Ajv2020({ allErrors: true, strict: false });
addFormats(ajv);
const validate = ajv.compile(
  JSON.parse(readFileSync(join(ROOT, "schemas", "capability.schema.json"), "utf8")),
);

const REF = /\$\{\s*([A-Za-z_$][\w$]*)((?:\.[A-Za-z_$][\w$]*|\[\?[^\]]+\]|\[\d+\])*)\s*\}/g;

function* refs(value) {
  if (typeof value === "string") {
    for (const m of value.matchAll(REF)) yield { root: m[1], rest: m[2] ?? "" };
  } else if (Array.isArray(value)) {
    for (const el of value) yield* refs(el);
  } else if (value && typeof value === "object") {
    for (const el of Object.values(value)) yield* refs(el);
  }
}

const capDir = join(ROOT, "capabilities");
const manifests = readdirSync(capDir, { withFileTypes: true })
  .filter((d) => d.isDirectory() && existsSync(join(capDir, d.name, "manifest.yaml")))
  .map((d) => ({ dir: d.name, doc: parse(readFileSync(join(capDir, d.name, "manifest.yaml"), "utf8")) }));

for (const { dir, doc } of manifests) {
  const id = doc?.id ?? dir;

  if (!validate(doc)) {
    for (const e of validate.errors ?? []) fail(id, `schema: ${e.instancePath || "/"} ${e.message}`);
    continue; // structural lint assumes a valid shape
  }

  const inputNames = new Set(Object.keys(doc.runtime.inputs.properties ?? {}));
  const graph = doc.runtime.graph;
  const seen = new Set();

  const checkRef = (where, ref, { itemAllowed }) => {
    if (ref.root === "inputs") {
      const name = ref.rest.split(/[.[]/).filter(Boolean)[0];
      if (name && !inputNames.has(name)) fail(id, `${where}: \${inputs.${name}} is not a declared input`);
    } else if (ref.root === "steps") {
      const stepId = ref.rest.split(/[.[]/).filter(Boolean)[0];
      if (!stepId) fail(id, `${where}: bare \${steps} ref`);
      else if (!seen.has(stepId)) fail(id, `${where}: \${steps.${stepId}} does not reference an earlier step`);
    } else if (ref.root === "item") {
      if (!itemAllowed) fail(id, `${where}: \${item} outside a forEach step`);
    } else {
      fail(id, `${where}: unknown ref root \${${ref.root}}`);
    }
  };

  for (const step of graph) {
    const itemAllowed = Boolean(step.forEach);
    if (step.forEach) for (const r of refs(step.forEach)) checkRef(`graph.${step.id}.forEach`, r, { itemAllowed: false });
    if (step.when) for (const r of refs(step.when)) checkRef(`graph.${step.id}.when`, r, { itemAllowed: false });
    for (const r of refs(step.with ?? {})) checkRef(`graph.${step.id}.with`, r, { itemAllowed });
    seen.add(step.id);
  }

  for (const artifact of doc.runtime.outputs.artifacts) {
    if (artifact.from) {
      for (const r of refs(artifact.from)) checkRef(`outputs.artifacts.${artifact.key}.from`, r, { itemAllowed: false });
    } else if (!seen.has(artifact.key)) {
      fail(id, `outputs.artifacts.${artifact.key}: no \`from\` ref and no step named "${artifact.key}"`);
    }
  }
}

for (const e of errors) console.error(`FAIL  ${e}`);
console.log(`validated ${manifests.length} manifest(s) — ${errors.length} error(s)`);
process.exit(errors.length ? 1 : 0);
