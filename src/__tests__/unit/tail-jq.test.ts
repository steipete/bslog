import { afterEach, beforeEach, describe, expect, it, mock, spyOn } from "bun:test";
import * as childProcess from "node:child_process";
import { QueryAPI } from "../../api/query";
import { tailLogs } from "../../commands/tail";
import { useTestConfig } from "../fixtures/test-config";

describe("tailLogs jq integration", () => {
  useTestConfig();
  const entries = [{ dt: "2025-09-24 12:00:00.000000", raw: "{}", message: "hello" }];
  beforeEach(() => {
    spyOn(process.stdout, "write").mockReturnValue(true);
    spyOn(console, "log").mockImplementation(() => undefined);
    spyOn(console, "error").mockImplementation(() => undefined);
    spyOn(QueryAPI.prototype, "execute").mockResolvedValue(entries);
  });
  afterEach(() => mock.restore());

  it("pipes formatted JSON to jq and terminates its output with a newline", async () => {
    const jq = spyOn(childProcess, "spawnSync").mockReturnValue({
      pid: 1,
      output: [],
      stdout: '"trimmed"',
      stderr: "",
      status: 0,
      signal: null,
    });
    await tailLogs({ jq: ".[]", limit: 1 });
    expect(jq).toHaveBeenCalledWith("jq", [".[]"], {
      input: JSON.stringify(entries, null, 2),
      encoding: "utf8",
    });
    expect(process.stdout.write).toHaveBeenCalledWith('"trimmed"');
    expect(process.stdout.write).toHaveBeenLastCalledWith("\n");
    expect(console.log).not.toHaveBeenCalled();
    expect(console.error).not.toHaveBeenCalled();
  });

  it("reports a jq failure and prints the unfiltered JSON", async () => {
    spyOn(childProcess, "spawnSync").mockReturnValue({
      pid: 1,
      output: [],
      stdout: "",
      stderr: "parse error",
      status: 2,
      signal: null,
    });
    await tailLogs({ jq: ".[]", limit: 1 });
    expect(console.error).toHaveBeenCalledWith(
      expect.stringContaining("jq exited with status 2: parse error"),
    );
    expect(console.log).toHaveBeenCalledWith(JSON.stringify(entries, null, 2));
    expect(process.stdout.write).not.toHaveBeenCalled();
  });
});
