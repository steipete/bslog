import * as childProcess from "node:child_process";
import chalk from "chalk";
import { QueryAPI } from "../api/query";
import type { LogEntry, QueryOptions } from "../types";
import { loadConfig, resolveSourceAlias } from "../utils/config";
import { formatOutput, type OutputFormat } from "../utils/formatter";
import { resolveQueryLimit } from "../utils/limits";
import { splitNames } from "../utils/options";

export type TailOptions = Omit<QueryOptions, "fields"> & {
  fields?: string | string[];
  follow?: boolean;
  interval?: number | string;
  format?: string;
  jq?: string;
};

const DEFAULT_INTERVAL_MS = 2000;
const MAX_POLL_ROWS = 50;

export async function tailLogs(options: TailOptions): Promise<void> {
  const api = new QueryAPI();
  const config = loadConfig();
  const { follow, interval, format, jq, source, sources = [], fields, ...filters } = options;
  const outputFormat = resolveFormat(format, jq);
  const limit = resolveQueryLimit(filters.limit, config.defaultLimit);
  const names = [source, ...sources].map(resolveSourceAlias).filter((name) => !!name);
  const targets = names.length ? [...new Set(names)] : [resolveSourceAlias(config.defaultSource)];
  const multiple = targets.length > 1;
  const query: QueryOptions = { ...filters, fields: splitNames(fields) };
  if (follow) query.hotOnly = true;

  let latest = new Map<string | undefined, string>();

  async function read(polling: boolean) {
    const rowLimit = polling ? Math.min(MAX_POLL_ROWS, limit) : limit;
    const rows: LogEntry[] = [];
    const next = new Map(latest);
    for (const target of targets) {
      const previous = latest.get(target);
      const since = previous || query.since || (polling ? "1m" : undefined);
      const entries = await api.execute({ ...query, source: target, since, limit: rowLimit });
      if (!entries.length) continue;
      if (!previous || entries[0].dt > previous) next.set(target, entries[0].dt);
      for (const entry of entries) {
        rows.push(multiple ? { ...entry, source: target } : entry);
      }
    }

    if (multiple) {
      rows.sort((a, b) => (a.dt === b.dt ? 0 : a.dt < b.dt ? 1 : -1));
      rows.length = Math.min(rows.length, rowLimit);
    }

    const fresh = polling
      ? rows.filter((row) => {
          const previous = latest.get(
            multiple && typeof row.source === "string" ? row.source : targets[0],
          );
          return !previous || row.dt > previous;
        })
      : rows;
    if (fresh.length) printResults(fresh, outputFormat, jq);
    // A failed source or print must leave the previous poll's cursors intact.
    latest = next;
  }

  try {
    await read(false);
    if (!follow) return;
    console.error(chalk.gray("\nFollowing logs... (Press Ctrl+C to stop)"));
    scheduleFollowPoll(resolveInterval(interval), () => read(true));
    process.stdin.resume();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(chalk.red(`Tail error: ${message}`));
    process.exit(1);
  }
}

function scheduleFollowPoll(intervalMs: number, poll: () => Promise<void>): void {
  let inFlight = false;
  setInterval(async () => {
    if (inFlight) {
      return;
    }
    inFlight = true;
    try {
      await poll();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(chalk.red(`Polling error: ${message}`));
    } finally {
      inFlight = false;
    }
  }, intervalMs);
}

function resolveFormat(format: string | undefined, jqFilter?: string): OutputFormat {
  if (jqFilter) {
    return "json";
  }

  if (format === "json" || format === "table" || format === "csv" || format === "pretty") {
    return format;
  }
  return "pretty";
}

function resolveInterval(value?: number | string): number {
  const ms = typeof value === "string" ? Number.parseInt(value, 10) : value;
  return ms && Number.isFinite(ms) && ms > 0 ? ms : DEFAULT_INTERVAL_MS;
}

function printResults(entries: LogEntry[], format: OutputFormat, jqFilter?: string): void {
  const payload = formatOutput(entries, format);

  if (!jqFilter) {
    console.log(payload);
    return;
  }

  try {
    const result = childProcess.spawnSync("jq", [jqFilter], {
      input: payload,
      encoding: "utf8",
    });

    if (result.error) {
      console.error(chalk.red(`jq execution failed: ${result.error.message}`));
      console.log(payload);
      return;
    }

    if (result.status !== 0) {
      const stderr = result.stderr?.trim();
      if (stderr) {
        console.error(chalk.red(`jq exited with status ${result.status}: ${stderr}`));
      } else {
        console.error(chalk.red(`jq exited with status ${result.status}`));
      }
      console.log(payload);
      return;
    }

    const output = result.stdout ?? "";
    process.stdout.write(output);
    if (!output.endsWith("\n")) {
      process.stdout.write("\n");
    }
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(chalk.red(`jq integration error: ${message}`));
    console.log(payload);
  }
}
