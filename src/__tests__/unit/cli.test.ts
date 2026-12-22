import { expect, it } from "bun:test";
import { existsSync, writeFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { useTestConfig } from "../fixtures/test-config";
import { getConfigFile } from "../../utils/config";

useTestConfig();

function cli(args: string[]) {
  // A failed validation must never contact Better Stack, even on a regression.
  const stub = join(process.env.BSLOG_CONFIG_DIR!, "offline.js");
  writeFileSync(stub, 'globalThis.fetch = () => { throw new Error("unexpected request") };');
  return Bun.spawnSync([process.execPath, "--preload", stub, "src/index.ts", ...args], {
    stdin: "ignore",
    env: {
      BSLOG_CONFIG_DIR: process.env.BSLOG_CONFIG_DIR!,
      BETTERSTACK_API_TOKEN: "test",
      HOME: process.env.BSLOG_CONFIG_DIR!,
    },
  });
}

it("prints help without running commands or touching configuration", () => {
  for (const name of [
    "help",
    "sources",
    "sources list",
    "sources get",
    "config",
    "config set",
    "config source",
    "config show",
    "query",
    "sql",
    "search",
    "trace",
    "errors",
    "warnings",
    "tail",
  ]) {
    const result = cli([...name.split(" "), "--help"]);
    expect(result.exitCode).toBe(0);
    expect(result.stdout.toString()).toStartWith("Usage: bslog");
    expect(result.stderr.toString()).toBe("");
  }
  expect(existsSync(getConfigFile())).toBe(false);
});

it("rejects blank targets before using a saved source or modifying config and history", () => {
  const saved = JSON.stringify({ defaultSource: "saved", queryHistory: ["previous"] });
  writeFileSync(getConfigFile(), saved);
  for (const args of [
    ["tail", ""],
    ["errors", " "],
    ["warnings", "--sources", " "],
    ["search", ""],
    ["search", "word", "--level", ""],
    ["trace", " "],
    ["sources", "get", " "],
    ["config", "source", ""],
    ["config", "set", "source", " "],
    ["tail", "--subsystem", ""],
    ["query", "{ logs() { * } }", "--source", ""],
    ["sql", "  "],
  ]) {
    const result = cli(args);
    expect(result.exitCode).toBe(1);
    expect(result.stderr.toString()).toContain("non-blank");
    expect(readFileSync(getConfigFile(), "utf8")).toBe(saved);
  }
});
