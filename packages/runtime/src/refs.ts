/**
 * The `${...}` reference language — how a manifest wires steps together.
 *
 * Scopes: `inputs` (the run's validated inputs), `steps.<id>.output` (a prior
 * step's result; for a forEach step, the array of per-element results), and
 * `item` (the current element inside a fan-out).
 *
 * Semantics that matter:
 *  - A string that is EXACTLY one ref resolves to the raw value, type intact
 *    (`context: ${steps.load_context.output}` passes the object through).
 *  - A ref embedded in prose interpolates (objects render as JSON).
 *  - Property access on an array plucks across its elements.
 *  - `[?path]` filters an array to elements where `path` is truthy — the
 *    generic "only the ones that passed" selector.
 *  - `[N]` indexes.
 *  - A missing path resolves to undefined (whole-ref) or "" (interpolated) so
 *    optional inputs like ${inputs.angle} stay optional.
 */
import { RefResolutionError } from "./types.js";

export interface RefScope {
  inputs: Record<string, unknown>;
  /** Raw step results keyed by step id — `.output` in ref paths maps onto these. */
  steps: Record<string, unknown>;
  item?: unknown;
}

type Segment =
  | { kind: "prop"; name: string }
  | { kind: "index"; index: number }
  | { kind: "filter"; path: string };

const WHOLE_REF = /^\$\{([^}]+)\}$/;
const EMBEDDED_REF = /\$\{([^}]+)\}/g;

function parsePath(path: string): Segment[] {
  const segments: Segment[] = [];
  let rest = path.trim();
  while (rest.length > 0) {
    let m: RegExpExecArray | null;
    if ((m = /^\.?([A-Za-z_$][\w$]*)/.exec(rest))) {
      segments.push({ kind: "prop", name: m[1]! });
    } else if ((m = /^\[\?([^\]]+)\]/.exec(rest))) {
      segments.push({ kind: "filter", path: m[1]!.trim() });
    } else if ((m = /^\[(\d+)\]/.exec(rest))) {
      segments.push({ kind: "index", index: Number(m[1]) });
    } else {
      throw new RefResolutionError(path, `unparseable at "${rest}"`);
    }
    rest = rest.slice(m[0].length);
  }
  return segments;
}

function access(value: unknown, name: string): unknown {
  if (value === null || value === undefined) return undefined;
  if (Array.isArray(value)) return value.map((el) => access(el, name));
  return (value as Record<string, unknown>)[name];
}

function rootValue(scope: RefScope): Record<string, unknown> {
  // steps.<id>.output reads the raw result — expose each id as {output: value}.
  const steps: Record<string, unknown> = {};
  for (const [id, value] of Object.entries(scope.steps)) steps[id] = { output: value };
  const root: Record<string, unknown> = { inputs: scope.inputs, steps };
  if ("item" in scope) root["item"] = scope.item;
  return root;
}

export function resolvePath(path: string, scope: RefScope): unknown {
  let value: unknown = rootValue(scope);
  for (const seg of parsePath(path)) {
    if (seg.kind === "prop") {
      value = access(value, seg.name);
    } else if (seg.kind === "index") {
      if (!Array.isArray(value)) return undefined;
      value = value[seg.index];
    } else {
      if (!Array.isArray(value)) {
        throw new RefResolutionError(path, `[?${seg.path}] applied to a non-array`);
      }
      const predicate = parsePath(seg.path);
      value = value.filter((el) => {
        let v: unknown = el;
        for (const p of predicate) {
          if (p.kind !== "prop") return false;
          v = v === null || v === undefined ? undefined : (v as Record<string, unknown>)[p.name];
        }
        return Boolean(v);
      });
    }
  }
  return value;
}

/** Deep-resolve every ${...} in a value. See module doc for semantics. */
export function resolveRefs<T>(value: T, scope: RefScope): unknown {
  if (typeof value === "string") {
    const whole = WHOLE_REF.exec(value);
    if (whole) return resolvePath(whole[1]!, scope);
    return value.replace(EMBEDDED_REF, (_, path: string) => {
      const resolved = resolvePath(path, scope);
      if (resolved === undefined || resolved === null) return "";
      return typeof resolved === "object" ? JSON.stringify(resolved) : String(resolved);
    });
  }
  if (Array.isArray(value)) return value.map((el) => resolveRefs(el, scope));
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, resolveRefs(v, scope)]),
    );
  }
  return value;
}

/**
 * `when` expression evaluation. Deliberately small: truthiness of a path,
 * optional `!` negation, and one binary comparison (==, !=, >=, <=, >, <)
 * between paths/refs/literals. A capability needing more logic than this is
 * usually hiding a primitive.
 */
export function evaluate(expr: string, scope: RefScope): boolean {
  const trimmed = expr.trim();
  if (trimmed.startsWith("!")) return !evaluate(trimmed.slice(1), scope);

  for (const op of ["==", "!=", ">=", "<=", ">", "<"] as const) {
    const idx = trimmed.indexOf(op);
    if (idx > 0) {
      const left = operand(trimmed.slice(0, idx), scope);
      const right = operand(trimmed.slice(idx + op.length), scope);
      switch (op) {
        case "==": return looseEqual(left, right);
        case "!=": return !looseEqual(left, right);
        case ">=": return Number(left) >= Number(right);
        case "<=": return Number(left) <= Number(right);
        case ">": return Number(left) > Number(right);
        case "<": return Number(left) < Number(right);
      }
    }
  }
  const value = operand(trimmed, scope);
  return Array.isArray(value) ? value.length > 0 : Boolean(value);
}

function operand(raw: string, scope: RefScope): unknown {
  const text = raw.trim();
  const whole = WHOLE_REF.exec(text);
  if (whole) return resolvePath(whole[1]!, scope);
  if (/^-?\d+(\.\d+)?$/.test(text)) return Number(text);
  if (text === "true") return true;
  if (text === "false") return false;
  if (text === "null") return null;
  if (/^'.*'$/.test(text) || /^".*"$/.test(text)) return text.slice(1, -1);
  return resolvePath(text, scope);
}

function looseEqual(a: unknown, b: unknown): boolean {
  if (typeof a === "object" || typeof b === "object") {
    return JSON.stringify(a) === JSON.stringify(b);
  }
  return a === b;
}
