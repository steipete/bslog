import { afterAll, beforeAll, beforeEach, describe, expect, it, spyOn } from "bun:test";
import * as fs from "node:fs";
import { homedir } from "node:os";
import { join, resolve, sep } from "node:path";
import { showConfig } from "../../commands/config";
import {
  addToHistory,
  DEFAULT_QUERY_BASE_URL,
  getApiToken,
  getQueryCredentials,
  resolveSourceAlias,
  getConfigDir,
  getConfigFile,
  loadConfig,
  saveConfig,
  updateConfig,
} from "../../utils/config";
import { useTestConfig } from "./test-config";

describe("Config Utilities", () => {
  let CONFIG_DIR: string;
  let CONFIG_FILE: string;
  useTestConfig();
  const homeConfigDir = join(homedir(), ".bslog");
  const protectedDirs = [homeConfigDir, process.env.BSLOG_CONFIG_DIR].filter((dir): dir is string =>
    Boolean(dir),
  );
  const fileOperations = [
    "existsSync",
    "mkdirSync",
    "readFileSync",
    "rmSync",
    "writeFileSync",
  ] as const;
  let fileSpies: ReturnType<typeof watchFileOperations>;

  function watchFileOperations() {
    return fileOperations.map((operation) => spyOn(fs, operation));
  }

  beforeAll(() => {
    fileSpies = watchFileOperations();
  });

  afterAll(() => {
    try {
      for (const spy of fileSpies) {
        for (const [path] of spy.mock.calls) {
          const target = resolve(String(path));
          for (const dir of protectedDirs) {
            expect(target === dir || target.startsWith(`${dir}${sep}`)).toBe(false);
          }
        }
      }
    } finally {
      for (const spy of fileSpies) {
        spy.mockRestore();
      }
    }
  });

  beforeEach(() => {
    const dir = process.env.BSLOG_CONFIG_DIR;
    if (!dir || protectedDirs.includes(dir)) throw new Error("Missing disposable config directory");
    CONFIG_DIR = dir;
    CONFIG_FILE = join(dir, "config.json");
  });

  describe("config path isolation", () => {
    it("should use the temporary config directory instead of the real home path", () => {
      expect(getConfigDir()).toBe(CONFIG_DIR);
      expect(getConfigFile()).toBe(CONFIG_FILE);
      expect(getConfigFile().startsWith(join(homedir(), ".bslog"))).toBe(false);
    });

    it("should resolve config paths on every invocation", () => {
      saveConfig({ defaultLimit: 150 });

      const otherConfigDir = join(CONFIG_DIR, "other");
      process.env.BSLOG_CONFIG_DIR = otherConfigDir;

      expect(getConfigDir()).toBe(otherConfigDir);
      expect(getConfigFile()).toBe(join(otherConfigDir, "config.json"));
      expect(loadConfig().defaultLimit).toBe(100);

      saveConfig({ defaultLimit: 250 });
      expect(loadConfig().defaultLimit).toBe(250);

      process.env.BSLOG_CONFIG_DIR = CONFIG_DIR;
      expect(loadConfig().defaultLimit).toBe(150);
    });

    it.each([undefined, ""])("should use the default path when the override is %p", (override) => {
      if (override === undefined) {
        delete process.env.BSLOG_CONFIG_DIR;
      } else {
        process.env.BSLOG_CONFIG_DIR = override;
      }

      // Resolve paths only; never load or save the real home config.
      expect(getConfigDir()).toBe(join(homedir(), ".bslog"));
      expect(getConfigFile()).toBe(join(homeConfigDir, "config.json"));
    });
  });

  describe("loadConfig", () => {
    it("should return default config when file does not exist", () => {
      const config = loadConfig();

      expect(config.defaultLimit).toBe(100);
      expect(config.outputFormat).toBe("json");
      expect(config.defaultLogLevel).toBe("all");
      expect(config.queryHistory).toEqual([]);
      expect(config.savedQueries).toEqual({});
    });

    it("should load existing config from file", () => {
      const testConfig = {
        defaultSource: "test-source",
        defaultLimit: 200,
        outputFormat: "pretty" as const,
        queryHistory: ["test query"],
        savedQueries: { test: "query" },
        defaultLogLevel: "warning",
      };

      saveConfig(testConfig);
      const loaded = loadConfig();

      expect(loaded.defaultSource).toBe("test-source");
      expect(loaded.defaultLimit).toBe(200);
      expect(loaded.outputFormat).toBe("pretty");
      expect(loaded.queryHistory).toEqual(["test query"]);
      expect(loaded.savedQueries).toEqual({ test: "query" });
      expect(loaded.defaultLogLevel).toBe("warning");
    });
  });

  describe("saveConfig", () => {
    it("should create config directory if it does not exist", () => {
      fs.rmSync(CONFIG_DIR, { recursive: true });

      const config = {
        defaultLimit: 150,
        outputFormat: "json" as const,
      };

      saveConfig(config);

      expect(fs.existsSync(CONFIG_DIR)).toBe(true);
      expect(fs.existsSync(CONFIG_FILE)).toBe(true);
    });

    it("should save config as formatted JSON", () => {
      const config = {
        defaultSource: "production",
        defaultLimit: 100,
        outputFormat: "pretty" as const,
      };

      saveConfig(config);

      const content = fs.readFileSync(CONFIG_FILE, "utf-8");
      const parsed = JSON.parse(content);

      expect(parsed.defaultSource).toBe("production");
      expect(content).toContain("\n"); // Check for formatting
    });
  });

  describe("updateConfig", () => {
    it.each(["{", "null", "42", '["keep"]', '{"queryHistory":"keep"}'])(
      "preserves invalid config %s",
      (content) => {
        fs.writeFileSync(CONFIG_FILE, content);

        expect(() => updateConfig({ defaultLimit: 5 })).toThrow(
          /Refusing to overwrite invalid config/,
        );
        expect(fs.readFileSync(CONFIG_FILE, "utf-8")).toBe(content);
      },
    );

    it("should merge updates with existing config", () => {
      const initial = {
        defaultSource: "dev",
        defaultLimit: 100,
        outputFormat: "json" as const,
      };

      saveConfig(initial);

      updateConfig({
        defaultLimit: 200,
        outputFormat: "pretty",
      });

      const result = loadConfig();

      expect(result.defaultSource).toBe("dev"); // Unchanged
      expect(result.defaultLimit).toBe(200); // Updated
      expect(result.outputFormat).toBe("pretty"); // Updated
    });

    it("should round-trip a custom queryBaseUrl", () => {
      saveConfig({
        defaultLimit: 100,
        outputFormat: "json" as const,
      });

      updateConfig({
        queryBaseUrl: "https://us-east-1-connect.betterstackdata.com",
      });

      const result = loadConfig();

      expect(result.queryBaseUrl).toBe("https://us-east-1-connect.betterstackdata.com");
      expect(result.defaultLimit).toBe(100);
    });

    it("should add new properties", () => {
      const initial = {
        defaultLimit: 100,
        outputFormat: "json" as const,
      };

      saveConfig(initial);

      updateConfig({
        defaultSource: "new-source",
      });

      const result = loadConfig();

      expect(result.defaultSource).toBe("new-source");
      expect(result.defaultLimit).toBe(100);
    });
  });

  describe("addToHistory", () => {
    it.each(["{", "null", '["keep"]', '{"queryHistory":"keep"}'])(
      "skips history for invalid config %s",
      (content) => {
        fs.writeFileSync(CONFIG_FILE, content);
        expect(() => addToHistory("SELECT 1")).not.toThrow();
        expect(fs.readFileSync(CONFIG_FILE, "utf-8")).toBe(content);
      },
    );

    it("keeps the configured region when history cannot be updated", () => {
      const queryBaseUrl = "https://query.invalid";
      fs.writeFileSync(CONFIG_FILE, JSON.stringify({ queryBaseUrl, queryHistory: "invalid" }));
      addToHistory("SELECT 1");
      expect(loadConfig().queryBaseUrl).toBe(queryBaseUrl);
    });

    it("should add query to beginning of history", () => {
      saveConfig({
        defaultLimit: 100,
        outputFormat: "json",
        queryHistory: ["old query"],
      });

      addToHistory("new query");

      const config = loadConfig();
      expect(config.queryHistory).toEqual(["new query", "old query"]);
    });

    it("should limit history to 100 entries", () => {
      const history = Array.from({ length: 100 }, (_, i) => `query ${i}`);

      saveConfig({
        defaultLimit: 100,
        outputFormat: "json",
        queryHistory: history,
      });

      addToHistory("new query");

      const config = loadConfig();
      expect(config.queryHistory?.length).toBe(100);
      expect(config.queryHistory?.[0]).toBe("new query");
      expect(config.queryHistory?.[99]).toBe("query 98"); // Last old query kept
    });

    it("should create history array if it does not exist", () => {
      saveConfig({
        defaultLimit: 100,
        outputFormat: "json",
      });

      addToHistory("first query");

      const config = loadConfig();
      expect(config.queryHistory).toEqual(["first query"]);
    });
  });

  describe("API credentials", () => {
    it("rejects a missing Telemetry token", () => {
      delete process.env.BETTERSTACK_API_TOKEN;
      expect(getApiToken).toThrow("BETTERSTACK_API_TOKEN environment variable is not set");
    });

    it("reads the token and both Query API settings from the environment", () => {
      expect(getApiToken()).toBe("test-token");
      expect(getQueryCredentials()).toEqual({ username: "test-user", password: "test-pass" });
    });

    it("reports missing and partial query credentials", () => {
      delete process.env.BETTERSTACK_QUERY_PASSWORD;
      expect(getQueryCredentials()).toEqual({ username: "test-user", password: undefined });
      delete process.env.BETTERSTACK_QUERY_USERNAME;
      expect(getQueryCredentials()).toEqual({ username: undefined, password: undefined });
    });
  });

  describe("resolveSourceAlias", () => {
    it("should resolve common aliases", () => {
      expect(resolveSourceAlias("dev")).toBe("sweetistics-dev");
      expect(resolveSourceAlias("development")).toBe("sweetistics-dev");
      expect(resolveSourceAlias("prod")).toBe("sweetistics");
      expect(resolveSourceAlias("production")).toBe("sweetistics");
      expect(resolveSourceAlias("staging")).toBe("sweetistics-staging");
      expect(resolveSourceAlias("test")).toBe("sweetistics-test");
    });

    it("should be case-insensitive for aliases", () => {
      expect(resolveSourceAlias("DEV")).toBe("sweetistics-dev");
      expect(resolveSourceAlias("Dev")).toBe("sweetistics-dev");
      expect(resolveSourceAlias("PROD")).toBe("sweetistics");
      expect(resolveSourceAlias("Prod")).toBe("sweetistics");
    });

    it("should return original source if not an alias", () => {
      expect(resolveSourceAlias("custom-source")).toBe("custom-source");
      expect(resolveSourceAlias("another-bucket")).toBe("another-bucket");
      expect(resolveSourceAlias("sweetistics-custom")).toBe("sweetistics-custom");
    });

    it("should return undefined for undefined input", () => {
      expect(resolveSourceAlias(undefined)).toBeUndefined();
    });

    it("should handle empty string", () => {
      expect(resolveSourceAlias("")).toBe("");
    });
  });

  describe("showConfig", () => {
    const sampleConfig = {
      defaultSource: "api-prod",
      defaultLimit: 250,
      outputFormat: "pretty" as const,
      queryHistory: ["{ logs(limit: 10) { * } }"],
      savedQueries: { recentErrors: '{ logs(level: "error", limit: 20) { dt } }' },
    };

    it.each([undefined, "https://us-east-1-connect.betterstackdata.com"])(
      "includes the query endpoint in JSON with override %p",
      (queryBaseUrl) => {
        const log = spyOn(console, "log").mockImplementation(() => undefined);
        const error = spyOn(console, "error").mockImplementation(() => undefined);
        try {
          saveConfig({ ...sampleConfig, queryBaseUrl });
          showConfig({ format: "json" });
          expect(log).toHaveBeenCalledTimes(1);
          expect(JSON.parse(String(log.mock.calls[0][0]))).toEqual({
            ...sampleConfig,
            defaultLogLevel: "all",
            queryBaseUrl: queryBaseUrl ?? DEFAULT_QUERY_BASE_URL,
          });
          expect(error).not.toHaveBeenCalled();
        } finally {
          log.mockRestore();
          error.mockRestore();
        }
      },
    );
  });
});
