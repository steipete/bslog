import type { QueryOptions } from "../types";
import { MAX_QUERY_LIMIT, normalizeLimitValue } from "../utils/limits";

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
    const value = args[key];
    if (value === undefined) continue;
    if (typeof value !== "string" || !value.trim())
      throw new Error(`Expected a non-blank ${key} string`);
    options[key] = value;
  }
  if (args.between !== undefined) {
    const range = args.between;
    if (
      !Array.isArray(range) ||
      range.length !== 2 ||
      !range.every((item) => typeof item === "string" && item.trim())
    ) {
      throw new Error("Expected two non-blank timestamps for between");
    }
    [options.since, options.until] = range;
  }
  if (args.where !== undefined) {
    if (!isRecord(args.where) || !Object.keys(args.where).length)
      throw new Error("Expected a non-empty where object");
    options.where = args.where;
  }

  const fields = selection
    .split(",")
    .map((field) => field.trim())
    .filter(Boolean);
  if (!fields.length) throw new Error("Select at least one field or *");
  if (fields[0] !== "*") options.fields = fields;
  return options;
}

function parsePairs(input: string, topLevel = false): Record<string, unknown> {
  const result: Record<string, unknown> = Object.create(null);
  for (const pair of splitTopLevel(input, ",")) {
    const [key, value] = splitTopLevel(pair, ":", 2).map((part) => part.trim());
    if (!key || !value) throw new Error(`Missing value for ${key || "filter"}`);
    // A nested field named limit is data, not a SQL row count.
    if (topLevel && key === "limit") {
      const limit = normalizeLimitValue(parseQuotedString(value) ?? value);
      if (limit === undefined)
        throw new Error(`Invalid limit, expected an integer from 1 to ${MAX_QUERY_LIMIT}`);
      result[key] = limit;
    } else {
      result[key] = parseValue(value);
    }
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
