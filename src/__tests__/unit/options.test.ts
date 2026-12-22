import { describe, expect, it } from "bun:test";
import { Command } from "commander";
import { normalizeLimitValue } from "../../utils/limits";
import { logCommand, logOptions, parseWhereOption, splitNames } from "../../utils/options";

describe("CLI option helpers", () => {
  describe("splitNames", () => {
    it("returns undefined for empty input", () => {
      expect(splitNames(undefined)).toBeUndefined();
      expect(splitNames("")).toBeUndefined();
    });

    it("deduplicates and trims sources", () => {
      expect(splitNames(["prod,dev", " prod "])).toEqual(["prod", "dev"]);
    });
  });

  describe("normalizeLimitValue", () => {
    it("parses numeric values", () => {
      expect(normalizeLimitValue("200")).toBe(200);
      expect(normalizeLimitValue(50)).toBe(50);
      expect(normalizeLimitValue("10000")).toBe(10000);
    });

    it("returns undefined for invalid values", () => {
      expect(normalizeLimitValue("foo")).toBeUndefined();
      expect(normalizeLimitValue("0")).toBeUndefined();
      expect(normalizeLimitValue("-5")).toBeUndefined();
      expect(normalizeLimitValue("1.5")).toBeUndefined();
      expect(normalizeLimitValue("1e3")).toBeUndefined();
      expect(normalizeLimitValue("10001")).toBeUndefined();
      expect(normalizeLimitValue(1.5)).toBeUndefined();
    });
  });

  describe("parseWhereOption", () => {
    it("parses simple equality expressions", () => {
      expect(parseWhereOption(["module=timeline", "env=production"])).toEqual({
        module: "timeline",
        env: "production",
      });
    });

    it("parses typed values", () => {
      expect(
        parseWhereOption(["attempt=5", "active=true", "deleted=false", "userId=null"]),
      ).toEqual({
        attempt: 5,
        active: true,
        deleted: false,
        userId: null,
      });
    });

    it("parses quoted and JSON values", () => {
      expect(
        parseWhereOption(["route='/api/timeline'", 'meta={"flag":true}', "ids=[1,2]"]),
      ).toEqual({
        route: "/api/timeline",
        meta: { flag: true },
        ids: [1, 2],
      });
    });

    it("returns undefined when no valid filters provided", () => {
      expect(parseWhereOption([])).toBeUndefined();
      expect(parseWhereOption(["invalid"])).toBeUndefined();
    });
  });

  it("passes shared log options and repeated filters through Commander", () => {
    const command = logCommand(new Command("tail"));
    command.parse([
      "node",
      "tail",
      "demo",
      "--hot-only",
      "--limit",
      "25",
      "--sources",
      "prod,dev",
      "--where",
      "module=timeline",
      "attempt=3",
      "--where",
      "active=true",
      "--jq",
      " .[] ",
    ]);
    expect(logOptions(command, command.args[0])).toMatchObject({
      source: "demo",
      hotOnly: true,
      limit: 25,
      sources: ["prod", "dev"],
      where: { module: "timeline", attempt: 3, active: true },
      jq: ".[]",
    });
  });

  it("keeps empty values, decimals, embedded equals and non-JSON text", () => {
    expect(parseWhereOption(["empty=", "ms=-.75", "url=a=b", "raw={invalid}"])).toEqual({
      empty: "",
      ms: -0.75,
      url: "a=b",
      raw: "{invalid}",
    });
  });
});

it("rejects missing and blank shared filters instead of using a default", () => {
  for (const flag of [
    "--limit",
    "--sources",
    "--fields",
    "--since",
    "--until",
    "--where",
    "--jq",
  ]) {
    for (const values of [[], [""], ["  "], ["--hot-only"]]) {
      const command = logCommand(new Command("tail"))
        .exitOverride()
        .configureOutput({ writeErr: () => {} });
      expect(() => command.parse([flag, ...values], { from: "user" })).toThrow(flag);
    }
  }
});
