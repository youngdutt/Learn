/**
 * export.csv — templated tabular export.
 *
 * Templates are DATA, loaded by name from templates/csv/<name>.yaml. The
 * primitive renders any template; it never knows which templates exist.
 *
 *   args: template (name), rows (array of objects), assets (optional array,
 *         aligned with rows by index)
 *   returns: { filename, rowCount, csv }
 *
 * Template columns: `from` is a dot-path into the row, `fromAsset` a dot-path
 * into the aligned asset, `default` a literal fallback.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse as parseYaml } from "yaml";
import { repoRoot } from "./root.js";
import { InvalidArgsError, TemplateNotFoundError, type Primitive, type PrimitiveContext } from "./types.js";

interface CsvTemplate {
  name: string;
  delimiter?: string;
  columns: { header: string; from?: string; fromAsset?: string; default?: string }[];
}

function dotGet(obj: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((acc, key) => {
    if (acc === null || acc === undefined) return undefined;
    return (acc as Record<string, unknown>)[key];
  }, obj);
}

function csvEscape(value: unknown, delimiter: string): string {
  const text = value === undefined || value === null ? "" : String(value);
  return text.includes(delimiter) || text.includes('"') || text.includes("\n")
    ? `"${text.replaceAll('"', '""')}"`
    : text;
}

export const exportCsv: Primitive = {
  name: "export.csv",
  async execute(args: Record<string, unknown>, _ctx: PrimitiveContext): Promise<unknown> {
    const templateName = args["template"];
    if (typeof templateName !== "string") {
      throw new InvalidArgsError("export.csv", "`template` (name) is required");
    }
    const rows = Array.isArray(args["rows"]) ? (args["rows"] as unknown[]) : null;
    if (!rows) throw new InvalidArgsError("export.csv", "`rows` must be an array");
    const assets = Array.isArray(args["assets"]) ? (args["assets"] as unknown[]) : [];

    const path = join(repoRoot(), "templates", "csv", `${templateName}.yaml`);
    if (!existsSync(path)) throw new TemplateNotFoundError("csv", templateName, path);
    const template = parseYaml(readFileSync(path, "utf8")) as CsvTemplate;
    const delimiter = template.delimiter ?? ",";

    const lines = [template.columns.map((c) => csvEscape(c.header, delimiter)).join(delimiter)];
    rows.forEach((row, i) => {
      lines.push(
        template.columns
          .map((col) => {
            let value: unknown;
            if (col.from) value = dotGet(row, col.from);
            else if (col.fromAsset) value = dotGet(assets[i], col.fromAsset);
            if (value === undefined || value === null) value = col.default;
            return csvEscape(value, delimiter);
          })
          .join(delimiter),
      );
    });
    return { filename: `${template.name}.csv`, rowCount: rows.length, csv: lines.join("\n") + "\n" };
  },
};
