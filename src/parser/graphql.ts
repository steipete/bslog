import type { QueryOptions } from "../types";
import { normalizeLimitValue } from "../utils/limits";

const NUMERIC_LITERAL_PATTERN = /^[+-]?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/;

export function parseGraphQLQuery(query: string): QueryOptions {
  const trimmed = query.trim();
  const body = trimmed.startsWith("{") && trimmed.endsWith("}") ? trimmed.slice(1, -1) : trimmed;
  const match = body.match(/logs\s*\((.*?)\)\s*\{(.*?)\}/s);
  if (!match) throw new Error("Invalid query format. Expected: { logs(...) { ... } }");

  const [, argumentsText, selection] = match;
  const args = parsePairs(argumentsText, true);
  const options: QueryOptions = {};
  if (typeof args.limit === "number") options.limit = args.limit;
  for (const key of ["level", "subsystem", "since", "until", "search", "source"] as const) {
    if (typeof args[key] === "string") options[key] = args[key];
  }
  if (Array.isArray(args.between) && args.between.length === 2) {
    const [since, until] = args.between;
    if (typeof since === "string" && typeof until === "string") {
      options.since = since;
      options.until = until;
    }
  }
  if (isRecord(args.where)) options.where = args.where;

  const fields = selection
    .split(",")
    .map((field) => field.trim())
    .filter(Boolean);
  if (fields.length && fields[0] !== "*") options.fields = fields;
  return options;
}

function parsePairs(input: string, topLevel = false): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const pair of splitTopLevel(input, ",")) {
    const [key, value] = splitTopLevel(pair, ":", 2).map((part) => part.trim());
    if (!key || !value) continue;
    // A nested field named limit is data, not a SQL row count.
    result[key] =
      topLevel && key === "limit"
        ? normalizeLimitValue(parseQuotedString(value) ?? value)
        : parseValue(value);
  }
  return result;
}

function splitTopLevel(input: string, separator: string, maxParts = Infinity): string[] {
  const parts: string[] = [];
  let start = 0;
  let quote: string | null = null;
  let depth = 0;
  for (let index = 0; index < input.length; index += 1) {
    const char = input[index];
    if (quote) {
      if (char === "\\") {
        index += 1;
      } else if (char === quote) {
        quote = null;
      }
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
    } else if (char === "{" || char === "[") {
      depth += 1;
    } else if (char === "}" || char === "]") {
      depth -= 1;
    } else if (char === separator && depth === 0) {
      parts.push(input.slice(start, index));
      start = index + 1;
      if (parts.length === maxParts - 1) {
        break;
      }
    }
  }
  if (input.slice(start).trim()) {
    parts.push(input.slice(start));
  }
  return parts;
}

function parseValue(value: string): unknown {
  const quoted = parseQuotedString(value);
  if (quoted !== undefined) return quoted;
  if (NUMERIC_LITERAL_PATTERN.test(value)) return Number(value);
  if (value === "true" || value === "false") return value === "true";
  if (value.startsWith("{") && value.endsWith("}")) return parsePairs(value.slice(1, -1));
  if (value.startsWith("[") && value.endsWith("]")) {
    return splitTopLevel(value.slice(1, -1), ",").map((item) => parseValue(item.trim()));
  }
  return value;
}

function parseQuotedString(value: string): string | undefined {
  if (
    (value.startsWith("'") && value.endsWith("'")) ||
    (value.startsWith('"') && value.endsWith('"'))
  ) {
    return value.slice(1, -1);
  }

  return undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
