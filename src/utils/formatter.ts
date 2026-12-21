import chalk from "chalk";
import Table from "cli-table3";

export type OutputFormat = "json" | "table" | "csv" | "pretty";
export type DisplayRow = Record<string, unknown>;

export function formatOutput(data: DisplayRow[], format: OutputFormat = "json"): string {
  switch (format) {
    case "pretty":
      return data.map(formatPretty).join("\n");
    case "table":
    case "csv":
      return formatColumns(data, format);
    default:
      return JSON.stringify(data, null, 2);
  }
}

function formatColumns(data: DisplayRow[], format: "csv" | "table"): string {
  if (!data.length) return format === "csv" ? "" : "No results found";
  const columns = new Set<string>();
  for (const entry of data) {
    for (const key of Object.keys(entry)) columns.add(key);
  }
  const headers = [...columns];
  const cells = (entry: DisplayRow) =>
    headers.map((key) => {
      const value = entry[key];
      if (value == null) return "";
      return typeof value === "object" ? JSON.stringify(value) : String(value);
    });

  if (format === "csv") {
    const lines = [headers.map(escapeCSV).join(",")];
    for (const entry of data) lines.push(cells(entry).map(escapeCSV).join(","));
    return lines.join("\n");
  }

  const widths = new Map([
    ["dt", 20],
    ["raw", 50],
    ["message", 40],
  ]);
  const table = new Table({
    head: headers,
    wordWrap: true,
    colWidths: headers.map((key) => widths.get(key) ?? null),
  });
  for (const entry of data) table.push(cells(entry));
  return table.toString();
}

function escapeCSV(value: string): string {
  return /[,"\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

const mainFields = new Set(["dt", "raw", "level", "message", "subsystem", "time", "severity"]);

function formatPretty(entry: DisplayRow): string {
  const raw = parseRaw(entry.raw);
  const timestamp = chalk.gray(typeof entry.dt === "string" ? entry.dt : "No timestamp");
  const level = typeof entry.level === "string" ? entry.level : extractLevel(raw, entry.raw);
  const subsystem = text(entry.subsystem) ?? text(raw?.subsystem ?? raw?.service ?? raw?.component);
  const message =
    text(entry.message) ??
    (raw
      ? (text(raw.message ?? raw.msg) ?? JSON.stringify(raw))
      : (text(entry.raw) ?? JSON.stringify(entry)));

  const label = subsystem ? ` ${chalk.cyan(`[${subsystem}]`)}` : "";
  const lines = [`[${timestamp}] ${formatLevel(level)}${label} ${message}`];
  const extras: DisplayRow = {};
  if (!raw && entry.raw !== undefined) extras.raw = entry.raw;
  for (const row of [raw, entry]) {
    if (!row) continue;
    for (const [key, value] of Object.entries(row)) {
      if (!mainFields.has(key)) extras[key] = value;
    }
  }
  for (const [key, value] of Object.entries(extras)) {
    const formatted =
      value && typeof value === "object" ? JSON.stringify(value, null, 2) : String(value);
    lines.push(`  ${chalk.gray(key)}: ${formatted}`);
  }
  return lines.join("\n");
}

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.length ? value : undefined;
}

function extractLevel(parsed: DisplayRow | null, raw: unknown): string | undefined {
  if (!parsed) return text(raw)?.match(/\b(ERROR|WARN|WARNING|INFO|DEBUG|FATAL)\b/i)?.[1];
  const { vercel } = parsed;
  return (
    text(parsed.level) ??
    text(parsed.severity) ??
    (vercel && typeof vercel === "object" && "level" in vercel ? text(vercel.level) : undefined)
  );
}

function formatLevel(level?: string): string {
  if (!level) return chalk.gray("LOG");
  const label = level.toUpperCase();
  switch (level.toLowerCase()) {
    case "error":
    case "fatal":
      return chalk.red(label);
    case "warn":
    case "warning":
      return chalk.yellow(label);
    case "info":
      return chalk.blue(label);
    case "debug":
      return chalk.gray(label);
    default:
      return chalk.white(label);
  }
}

function parseRaw(raw: unknown): DisplayRow | null {
  if (typeof raw === "string") {
    try {
      raw = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  return raw && typeof raw === "object" ? (raw as DisplayRow) : null;
}
