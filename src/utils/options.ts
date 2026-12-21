import type { Command } from "commander";
import type { TailOptions } from "../commands/tail";
import { DEFAULT_QUERY_LIMIT, normalizeLimitValue } from "./limits";

export function logCommand(command: Command): Command {
  return command
    .argument("[source]", "Source name or alias")
    .option("-n, --limit <number>", "Number of logs to fetch", String(DEFAULT_QUERY_LIMIT))
    .option("--since <time>", "Time lower bound (e.g., 1h, 2d, 2024-01-01)")
    .option("--until <time>", "Time upper bound (e.g., 2024-01-01T12:00)")
    .option("--format <type>", "Output format (json|table|csv|pretty)", "pretty")
    .option("--fields <names>", "Comma-separated list of fields to select (e.g., dt,message,level)")
    .option("--sources <names>", "Comma-separated list of sources to merge")
    .option("--hot-only", "Query hot storage only (faster, excludes archived logs)")
    .option(
      "--where <filter...>",
      "Filter JSON fields (field=value). Repeat to add multiple filters",
      (value: string, previous: string[]) => [...previous, value],
      [],
    )
    .option("--jq <filter>", "Pipe JSON output through jq (requires jq in PATH)")
    .option("-v, --verbose", "Show SQL query and debug information");
}

type LogFlags = Omit<TailOptions, "limit" | "sources" | "where"> & {
  limit: string;
  sources?: string;
  where: string[];
};

export function logOptions(command: Command, source?: string): TailOptions {
  const { limit, sources, where, jq, ...flags } = command.opts<LogFlags>();
  return {
    ...flags,
    source,
    limit:
      command.getOptionValueSource("limit") === "default" ? undefined : normalizeLimitValue(limit),
    sources: splitNames(sources),
    where: parseWhereOption(where),
    jq: jq?.trim() || undefined,
  };
}

export function splitNames(input?: string | string[]): string[] | undefined {
  if (!input) return undefined;
  const values = Array.isArray(input) ? input : [input];
  const names = values
    .flatMap((value) => value.split(","))
    .map((name) => name.trim())
    .filter(Boolean);
  return names.length ? [...new Set(names)] : undefined;
}

export function parseWhereOption(input: string[]): Record<string, unknown> | undefined {
  const where: Record<string, unknown> = {};
  for (const raw of input) {
    const equals = raw.indexOf("=");
    if (equals < 1) continue;
    const key = raw.slice(0, equals).trim();
    if (key) where[key] = parseWhereValue(raw.slice(equals + 1).trim());
  }
  return Object.keys(where).length ? where : undefined;
}

function parseWhereValue(value: string): unknown {
  if (value.length >= 2 && (value[0] === '"' || value[0] === "'") && value.at(-1) === value[0]) {
    value = value.slice(1, -1);
  }

  switch (value.toLowerCase()) {
    case "null":
      return null;
    case "true":
      return true;
    case "false":
      return false;
  }

  if (/^-?(?:\d*\.)?\d+$/.test(value)) return Number(value);
  if (
    (value.startsWith("{") && value.endsWith("}")) ||
    (value.startsWith("[") && value.endsWith("]"))
  ) {
    try {
      return JSON.parse(value);
    } catch {
      return value;
    }
  }
  return value;
}
