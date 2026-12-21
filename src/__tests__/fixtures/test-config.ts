import { afterEach, beforeEach } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export function useTestConfig() {
  const overrides = {
    BETTERSTACK_API_TOKEN: "test-token",
    BETTERSTACK_QUERY_USERNAME: "test-user",
    BETTERSTACK_QUERY_PASSWORD: "test-pass",
    BSLOG_QUERY_HOST: "https://query.invalid",
    BSLOG_CONFIG_DIR: "",
  };
  const saved = new Map<string, string | undefined>();

  beforeEach(() => {
    overrides.BSLOG_CONFIG_DIR = mkdtempSync(join(tmpdir(), "bslog-test-"));
    for (const [key, value] of Object.entries(overrides)) {
      saved.set(key, process.env[key]);
      process.env[key] = value;
    }
  });

  afterEach(() => {
    for (const [key, value] of saved) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    rmSync(overrides.BSLOG_CONFIG_DIR, { recursive: true, force: true });
  });
}
