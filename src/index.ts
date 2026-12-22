#!/usr/bin/env bun

import chalk from "chalk";
import { Command } from "commander";
import packageJson from "../package.json";
import { setConfig, showConfig } from "./commands/config";
import { runQuery, runSql } from "./commands/query";
import { getSource, listSources } from "./commands/sources";
import { tailLogs } from "./commands/tail";
import { traceRequest } from "./commands/trace";
import { filterValue, logCommand, logOptions, nonBlank } from "./utils/options";

// Load local defaults without overriding values already set in the shell.
try {
  const fs = require("node:fs");
  const path = require("node:path");
  const envPath = path.resolve(process.cwd(), ".env");
  if (fs.existsSync(envPath)) {
    const envContent = fs.readFileSync(envPath, "utf8");
    envContent.split("\n").forEach((line: string) => {
      const [key, ...valueParts] = line.split("=");
      if (key && valueParts.length > 0) {
        const value = valueParts.join("=").trim();
        if (process.env[key.trim()] === undefined) {
          process.env[key.trim()] = value.replace(/^["']|["']$/g, "");
        }
      }
    });
  }
} catch {
  // Ignore errors, environment variables might be set elsewhere
}

const program = new Command();

program
  .name("bslog")
  .description("Better Stack log query CLI with GraphQL-inspired syntax")
  .version(packageJson.version);

program
  .command("query")
  .argument("<query>", "GraphQL-like query string", nonBlank)
  .option("-s, --source <name>", "Source name", filterValue)
  .option("-f, --format <type>", "Output format (json|table|csv|pretty)", "pretty")
  .option("--hot-only", "Query hot storage only (faster, excludes archived logs)")
  .option("-v, --verbose", "Show SQL query and debug information")
  .description("Query logs using GraphQL-like syntax")
  .action(runQuery);

program
  .command("sql")
  .argument("<sql>", "Raw ClickHouse SQL query", nonBlank)
  .option("-f, --format <type>", "Output format (json|table|csv|pretty)", "json")
  .option("-v, --verbose", "Show SQL query and debug information")
  .description("Execute raw ClickHouse SQL query")
  .action(runSql);

logCommand(program.command("tail"))
  .description(
    "Tail logs (similar to tail -f)\nExamples:\n  bslog tail                    # use default source\n  bslog tail sweetistics-dev    # use specific source\n  bslog tail prod -n 50         # tail production logs",
  )
  .option("-l, --level <level>", "Filter by log level", filterValue)
  .option("--subsystem <name>", "Filter by subsystem", filterValue)
  .option("-f, --follow", "Follow log output")
  .option("--interval <ms>", "Polling interval in milliseconds", filterValue, "2000")
  .action(function (source?: string) {
    return tailLogs(logOptions(this, source));
  });

logCommand(program.command("errors"))
  .description(
    "Show only error logs\nExamples:\n  bslog errors                  # use default source\n  bslog errors sweetistics-dev  # errors from dev\n  bslog errors prod --since 1h  # recent prod errors",
  )
  .action(function (source?: string) {
    return tailLogs({ ...logOptions(this, source), level: "error" });
  });

logCommand(program.command("warnings"))
  .description("Show only warning logs")
  .action(function (source?: string) {
    return tailLogs({ ...logOptions(this, source), level: "warning" });
  });

logCommand(
  program
    .command("search")
    .argument("<pattern>", "Substring or expression to search for", nonBlank),
)
  .description(
    'Search logs for a pattern\nExamples:\n  bslog search "error"                    # search in default source\n  bslog search "error" sweetistics-dev    # search in dev\n  bslog search "timeout" prod --since 1h  # search recent prod logs',
  )
  .option("-l, --level <level>", "Filter by log level", filterValue)
  .action(function (search: string, source?: string) {
    return tailLogs({ ...logOptions(this, source), search });
  });

logCommand(
  program.command("trace").argument("<requestId>", "Request identifier to trace", nonBlank),
)
  .description("Fetch all logs sharing a requestId across one or more sources")
  .action(function (requestId: string, source?: string) {
    return traceRequest(requestId, logOptions(this, source));
  });

const sources = program.command("sources").description("Manage log sources");

sources
  .command("list")
  .option("-f, --format <type>", "Output format (json|table|pretty)", "pretty")
  .description("List all available sources")
  .action(listSources);

sources
  .command("get")
  .argument("<name>", "Source name", nonBlank)
  .option("-f, --format <type>", "Output format (json|pretty)", "pretty")
  .description("Get details about a specific source")
  .action(getSource);

const config = program.command("config").description("Manage configuration");

config
  .command("set")
  .argument("<key>", "Configuration key (source|limit|format|logLevel|queryBaseUrl)", nonBlank)
  .argument("<value>", "Configuration value", nonBlank)
  .description("Set a configuration value")
  .action(setConfig);

config
  .command("show")
  .option("-f, --format <type>", "Output format (json|pretty)", "pretty")
  .description("Show current configuration")
  .action(showConfig);

config
  .command("source")
  .argument("<name>", "Source name", nonBlank)
  .description("Set default source (shorthand for config set source)")
  .action((name) => {
    setConfig("source", name);
  });

program.on("--help", () => {
  console.log("");
  console.log(chalk.bold("Examples:"));
  console.log("");
  console.log("  # GraphQL-like queries:");
  console.log('  $ bslog query "{ logs(limit: 100) { dt, level, message } }"');
  console.log("  $ bslog query \"{ logs(level: 'error', since: '1h') { * } }\"");
  console.log("  $ bslog query \"{ logs(where: { subsystem: 'api' }) { dt, message } }\"");
  console.log("");
  console.log("  # Simple commands:");
  console.log("  $ bslog tail -n 50                    # Last 50 logs");
  console.log("  $ bslog tail -f                       # Follow logs");
  console.log("  $ bslog errors --since 1h             # Errors from last hour");
  console.log('  $ bslog search "authentication failed"');
  console.log(
    '  $ bslog search "timeline" --where module=timeline --where env=production --until 2025-09-24T18:00',
  );
  console.log("  $ bslog tail --format json --jq '.[] | {dt, message}'");
  console.log("");
  console.log("  # Sources:");
  console.log("  $ bslog sources list                  # List all sources");
  console.log("  $ bslog config source sweetistics-dev # Set default source");
  console.log("");
  console.log("  # Raw SQL:");
  console.log('  $ bslog sql "SELECT * FROM remote(t123_logs) LIMIT 10"');
  console.log("");
  console.log(chalk.bold("Authentication:"));
  console.log("  Requires environment variables for Better Stack API access:");
  console.log("  - BETTERSTACK_API_TOKEN        # For sources discovery");
  console.log("  - BETTERSTACK_QUERY_USERNAME   # For log queries");
  console.log("  - BETTERSTACK_QUERY_PASSWORD   # For log queries");
  console.log("");
  console.log("  Add to ~/.zshrc (or ~/.bashrc) then reload with:");
  console.log(chalk.dim("  $ source ~/.zshrc"));
});

await program.parseAsync();

if (program.args.length === 0) {
  program.help();
}
