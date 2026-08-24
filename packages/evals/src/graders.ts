import { readFileSync } from "node:fs";
import { join } from "node:path";
import { repoRoot, structuredCall, stubMode, validateAgainstSchema } from "@citeseen/primitives";
import type { Assertion, CheckSpec, GraderResult } from "./types.js";

/** Values available to grader paths and ${...} expected-value refs. */
export interface GraderScope {
  inputs: Record<string, unknown>;
  artifacts: Record<string, unknown>;
  costUnits: number;
}

const WHOLE_REF = /^\$\{([^}]+)\}$/;

function dotGet(obj: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((acc, key) => {
    if (acc === null || acc === undefined) return undefined;
    if (Array.isArray(acc) && !/^\d+$/.test(key)) return acc.map((el) => dotGet(el, key));
    return (acc as Record<string, unknown>)[key];
  }, obj);
}

function resolveExpected(value: unknown, scope: GraderScope): unknown {
  if (typeof value === "string") {
    const m = WHOLE_REF.exec(value);
    if (m) return dotGet(scope, m[1]!.trim());
  }
  return value;
}

export async function runCheck(
  check: CheckSpec,
  scope: GraderScope,
  capabilityId: string,
): Promise<GraderResult> {
  switch (check.grader) {
    case "schema": {
      const schemaPath = join(repoRoot(), "capabilities", capabilityId, check.schemaFile);
      const schema = JSON.parse(readFileSync(schemaPath, "utf8")) as Record<string, unknown>;
      const value = dotGet(scope, check.target);
      const targets = check.each
        ? Array.isArray(value)
          ? value
          : [undefined]
        : [value];
      const failures: string[] = [];
      targets.forEach((t, i) => {
        const { valid, errors } = validateAgainstSchema(schema, t);
        if (!valid) failures.push(`[${i}] ${errors.join("; ")}`);
      });
      return {
        grader: "schema",
        target: check.target,
        passed: failures.length === 0,
        ...(failures.length ? { detail: failures.slice(0, 5).join(" | ") } : {}),
      };
    }

    case "assertion": {
      const failures = check.assert
        .map((a) => assertOne(a, scope))
        .filter((f): f is string => f !== null);
      return {
        grader: "assertion",
        passed: failures.length === 0,
        ...(failures.length ? { detail: failures.join(" | ") } : {}),
      };
    }

    case "rubric": {
      if (stubMode()) {
        return {
          grader: "rubric",
          target: check.target,
          passed: false,
          skipped: true,
          detail: "model-stub mode: rubric cannot be graded honestly; excluded from pass rate",
        };
      }
      const subject = dotGet(scope, check.target);
      const verdictSchema = {
        type: "object",
        properties: {
          pass: { type: "boolean" },
          reasoning: { type: "string" },
        },
        required: ["pass", "reasoning"],
        additionalProperties: false,
      };
      const result = await structuredCall({
        tier: "reasoning-tier",
        schema: verdictSchema,
        prompt:
          `You are grading a capability's output against a rubric. Be strict; ` +
          `pass only if the rubric is clearly satisfied.\n\nRubric:\n${check.rubric}\n\n` +
          `Output under evaluation:\n${JSON.stringify(subject, null, 2)}`,
        maxTokens: 2000,
      });
      const verdict = result.output as { pass: boolean; reasoning: string };
      return {
        grader: "rubric",
        target: check.target,
        passed: verdict.pass,
        detail: verdict.reasoning,
      };
    }
  }
}

function assertOne(a: Assertion, scope: GraderScope): string | null {
  const actual = dotGet(scope, a.path);
  if (a.exists !== undefined) {
    const exists = actual !== undefined && actual !== null;
    if (exists !== a.exists) return `${a.path}: exists=${exists}, expected ${a.exists}`;
  }
  if (a.equals !== undefined) {
    const expected = resolveExpected(a.equals, scope);
    if (JSON.stringify(actual) !== JSON.stringify(expected)) {
      return `${a.path}: ${JSON.stringify(actual)} != ${JSON.stringify(expected)}`;
    }
  }
  if (a.lengthEquals !== undefined) {
    const expected = Number(resolveExpected(a.lengthEquals, scope));
    const len = Array.isArray(actual) || typeof actual === "string" ? actual.length : NaN;
    if (len !== expected) return `${a.path}: length ${len}, expected ${expected}`;
  }
  if (a.lengthGte !== undefined) {
    const expected = Number(resolveExpected(a.lengthGte, scope));
    const len = Array.isArray(actual) || typeof actual === "string" ? actual.length : NaN;
    if (!(len >= expected)) return `${a.path}: length ${len}, expected >= ${expected}`;
  }
  if (a.gte !== undefined) {
    const expected = Number(resolveExpected(a.gte, scope));
    if (!(Number(actual) >= expected)) return `${a.path}: ${actual} < ${expected}`;
  }
  if (a.lte !== undefined) {
    const expected = Number(resolveExpected(a.lte, scope));
    if (!(Number(actual) <= expected)) return `${a.path}: ${actual} > ${expected}`;
  }
  return null;
}
