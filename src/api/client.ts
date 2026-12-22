import type { Config, LogEntry } from "../types";
import { DEFAULT_QUERY_BASE_URL, getApiToken, loadConfig } from "../utils/config";

const TELEMETRY_BASE_URL = "https://telemetry.betterstack.com/api/v1";
const DEFAULT_TIMEOUT_MS = 30_000;

// Query credentials only work on the cluster that issued them.
export function resolveQueryBaseUrl(config: Pick<Config, "queryBaseUrl"> = loadConfig()): string {
  const override = process.env.BSLOG_QUERY_HOST;
  if (override !== undefined && !override.trim())
    throw new Error("BSLOG_QUERY_HOST must not be blank");
  return override ?? (config.queryBaseUrl || DEFAULT_QUERY_BASE_URL);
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
    if (!username?.trim() || !password?.trim()) {
      throw new Error(
        "Set both BETTERSTACK_QUERY_USERNAME and BETTERSTACK_QUERY_PASSWORD. " +
          "Get Query API credentials in Better Stack under Logs → Dashboards → Connect remotely.",
      );
    }
    const authorization = `Basic ${Buffer.from(`${username}:${password}`).toString("base64")}`;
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
          "Query API authentication failed: Malformed token. Check your Query API credentials in Better Stack under Logs → Dashboards → Connect remotely.",
        );
      }

      if (
        response.status === 403 ||
        response.status === 401 ||
        error.includes("Authentication failed")
      ) {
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
