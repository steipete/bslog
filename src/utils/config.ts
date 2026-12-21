import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { Config } from "../types";
import { DEFAULT_QUERY_LIMIT } from "./limits";

export function getConfigDir(): string {
  return process.env.BSLOG_CONFIG_DIR || join(homedir(), ".bslog");
}

export function getConfigFile(): string {
  return join(getConfigDir(), "config.json");
}

export const DEFAULT_QUERY_BASE_URL = "https://eu-nbg-2-connect.betterstackdata.com";

export function getApiToken(): string {
  const token = process.env.BETTERSTACK_API_TOKEN;
  if (!token) {
    throw new Error(
      "BETTERSTACK_API_TOKEN environment variable is not set.\n" +
        "Please add it to your shell configuration:\n" +
        'export BETTERSTACK_API_TOKEN="your_token_here"',
    );
  }
  return token;
}

export function getQueryCredentials(): { username?: string; password?: string } {
  const username = process.env.BETTERSTACK_QUERY_USERNAME;
  const password = process.env.BETTERSTACK_QUERY_PASSWORD;

  return { username, password };
}

class InvalidConfigError extends Error {
  constructor(path: string) {
    super(
      `Refusing to overwrite invalid config at ${path}. Back up and repair the JSON file before retrying.`,
    );
  }
}

const defaults = {
  defaultLimit: DEFAULT_QUERY_LIMIT,
  outputFormat: "json",
  defaultLogLevel: "all",
} as const;

function readConfig(): Config {
  const path = getConfigFile();
  if (!existsSync(path)) return { ...defaults, queryHistory: [], savedQueries: {} };

  const content = readFileSync(path, "utf-8");
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    throw new InvalidConfigError(path);
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new InvalidConfigError(path);
  }
  const config: Config = parsed;
  config.defaultLogLevel ||= defaults.defaultLogLevel;
  return config;
}

export function loadConfig(): Config {
  try {
    return readConfig();
  } catch {
    console.warn("Failed to load config, using defaults");
    return { ...defaults };
  }
}

export function saveConfig(config: Config): void {
  mkdirSync(getConfigDir(), { recursive: true });
  writeFileSync(getConfigFile(), JSON.stringify(config, null, 2));
}

function configForUpdate(): Config {
  const config = readConfig();
  const history = config.queryHistory;
  if (
    history !== undefined &&
    (!Array.isArray(history) || history.some((item) => typeof item !== "string"))
  ) {
    throw new InvalidConfigError(getConfigFile());
  }
  return config;
}

export function updateConfig(updates: Partial<Config>): void {
  saveConfig({ ...configForUpdate(), ...updates });
}

const HISTORY_LIMIT = 100;

export function addToHistory(query: string): void {
  try {
    const config = configForUpdate();
    config.queryHistory = [query, ...(config.queryHistory ?? [])].slice(0, HISTORY_LIMIT);
    saveConfig(config);
  } catch (error) {
    if (!(error instanceof InvalidConfigError)) throw error;
    console.warn(`Query history was not saved: ${error.message}`);
  }
}

const SOURCE_ALIASES: Record<string, string> = {
  dev: "sweetistics-dev",
  development: "sweetistics-dev",
  prod: "sweetistics",
  production: "sweetistics",
  staging: "sweetistics-staging",
  test: "sweetistics-test",
};

export function resolveSourceAlias(source: string | undefined): string | undefined {
  if (source === undefined || source === null) {
    return undefined;
  }

  // Check if it's an alias
  const aliased = SOURCE_ALIASES[source.toLowerCase()];
  if (aliased) {
    return aliased;
  }

  // Return as-is if not an alias
  return source;
}
