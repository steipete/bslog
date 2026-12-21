import type { Config, LogEntry } from "../types";
import { DEFAULT_QUERY_BASE_URL, getApiToken, loadConfig } from "../utils/config";

const TELEMETRY_BASE_URL = "https://telemetry.betterstack.com/api/v1";
const DEFAULT_TIMEOUT_MS = 30_000;

// Query credentials only work on the cluster that issued them.
export function resolveQueryBaseUrl(config: Pick<Config, "queryBaseUrl"> = loadConfig()): string {
  return process.env.BSLOG_QUERY_HOST || config.queryBaseUrl || DEFAULT_QUERY_BASE_URL;
}

export class BetterStackClient {
  private readonly token = getApiToken();

  async telemetry<T>(path: string): Promise<T> {
    const response = await fetch(`${TELEMETRY_BASE_URL}${path}`, {
      headers: { Authorization: `Bearer ${this.token}`, "Content-Type": "application/json" },
      signal: AbortSignal.timeout(DEFAULT_TIMEOUT_MS),
    });
    if (!response.ok) {
      throw new Error(`API request failed: ${response.status} - ${await response.text()}`);
    }
    return response.json() as Promise<T>;
  }

  async query<T extends Record<string, unknown> = LogEntry>(
    sql: string,
    username?: string,
    password?: string,
  ): Promise<T[]> {
    const authorization =
      username && password
        ? `Basic ${Buffer.from(`${username}:${password}`).toString("base64")}`
        : `Bearer ${this.token}`;
    const response = await fetch(resolveQueryBaseUrl(), {
      method: "POST",
      headers: { "Content-Type": "text/plain", Authorization: authorization },
      body: sql,
      signal: AbortSignal.timeout(DEFAULT_TIMEOUT_MS),
    });

    if (!response.ok) {
      const error = await response.text();

      if (response.status === 400 && error.includes("Malformed token")) {
        throw new Error(
          `Query API authentication failed: Malformed token\n\n` +
            `This usually means your Query API credentials are not set.\n\n` +
            `Current environment:\n` +
            `  BETTERSTACK_API_TOKEN: ${process.env.BETTERSTACK_API_TOKEN ? "✓ Set" : "✗ Not set"}\n` +
            `  BETTERSTACK_QUERY_USERNAME: ${process.env.BETTERSTACK_QUERY_USERNAME ? "✓ Set" : "✗ Not set"}\n` +
            `  BETTERSTACK_QUERY_PASSWORD: ${process.env.BETTERSTACK_QUERY_PASSWORD ? "✓ Set" : "✗ Not set"}\n\n` +
            `To fix this:\n` +
            `1. Add these to your ~/.zshrc or ~/.bashrc:\n` +
            `   export BETTERSTACK_QUERY_USERNAME="your_username"\n` +
            `   export BETTERSTACK_QUERY_PASSWORD="your_password"\n\n` +
            `2. Reload your shell:\n` +
            `   source ~/.zshrc\n\n` +
            `3. Or set them for this session:\n` +
            `   export BETTERSTACK_QUERY_USERNAME="your_username"\n` +
            `   export BETTERSTACK_QUERY_PASSWORD="your_password"\n\n` +
            `To get Query API credentials:\n` +
            `1. Go to Better Stack > Logs > Dashboards\n` +
            `2. Click "Connect remotely"\n` +
            `3. Create credentials and save them`,
        );
      }

      if (
        response.status === 403 ||
        response.status === 401 ||
        error.includes("Authentication failed")
      ) {
        if (!username || !password) {
          throw new Error(
            `Query API authentication failed.\n\n` +
              `The Query API requires separate credentials from your API token.\n` +
              `To create credentials:\n` +
              `1. Go to Better Stack > Logs > Dashboards\n` +
              `2. Click "Connect remotely"\n` +
              `3. Create credentials and save them\n\n` +
              `Then set them as environment variables:\n` +
              `export BETTERSTACK_QUERY_USERNAME="your_username"\n` +
              `export BETTERSTACK_QUERY_PASSWORD="your_password"`,
          );
        }
        throw new Error(`Authentication failed. Please check your Query API credentials.`);
      }

      throw new Error(`Query failed: ${response.status} - ${error}`);
    }

    const text = await response.text();

    // Parse JSONEachRow format (each line is a JSON object)
    const lines = text
      .trim()
      .split("\n")
      .filter((line) => line.length > 0);
    const rows: T[] = [];

    for (const line of lines) {
      try {
        const parsed = JSON.parse(line);
        if (parsed && typeof parsed === "object") {
          rows.push(parsed as T);
        } else {
          console.error("Unexpected row payload:", line);
        }
      } catch {
        console.error("Failed to parse line:", line);
      }
    }

    return rows;
  }
}
