import { afterEach, beforeEach, describe, expect, it, mock, spyOn } from "bun:test";
import { QueryAPI } from "../../api/query";
import { tailLogs, type TailOptions } from "../../commands/tail";
import { useTestConfig } from "../fixtures/test-config";

function row(second: number, message: string) {
  return { dt: `2025-09-24 12:00:0${second}.000000`, raw: "{}", message };
}

describe("tailLogs", () => {
  useTestConfig();
  let output: Array<{ message: string; source?: string }>;
  beforeEach(() => {
    output = [];
    spyOn(console, "log").mockImplementation((payload) => output.push(...JSON.parse(payload)));
    spyOn(console, "error").mockImplementation(() => undefined);
    spyOn(process.stdin, "resume").mockReturnValue(process.stdin);
  });
  afterEach(() => mock.restore());

  async function start(options: TailOptions) {
    let poll: (() => Promise<void>) | undefined;
    const timers: { setInterval: (fn: () => Promise<void>, delay: number) => void } = globalThis;
    spyOn(timers, "setInterval").mockImplementation((fn, delay) => {
      expect(delay).toBe(2000);
      poll = fn;
    });
    await tailLogs({ ...options, follow: true, format: "json" });
    if (!poll) throw new Error("follow did not schedule a poll");
    return poll;
  }

  it("deduplicates aliases and limits the sorted, annotated result across sources", async () => {
    const execute = spyOn(QueryAPI.prototype, "execute")
      .mockResolvedValueOnce([row(5, "A newest"), row(0, "A older")])
      .mockResolvedValueOnce([row(7, "B newest"), row(1, "B older")]);
    await tailLogs({
      source: "dev",
      sources: ["sweetistics-dev", "prod"],
      format: "json",
      limit: 3,
    });
    expect(execute.mock.calls.map(([options]) => options.source)).toEqual([
      "sweetistics-dev",
      "sweetistics",
    ]);
    expect(output.map(({ message, source }) => [message, source])).toEqual([
      ["B newest", "sweetistics"],
      ["A newest", "sweetistics-dev"],
      ["B older", "sweetistics"],
    ]);
  });

  it.each([{ sources: ["a"] }, { sources: ["a", "b"] }])(
    "serializes overlapping polls and skips repeats for %p",
    async ({ sources }) => {
      const gate = Promise.withResolvers<void>();
      const execute = spyOn(QueryAPI.prototype, "execute").mockImplementation(
        async ({ source, since }) => {
          if (!since) return [row(0, `base-${source}`)];
          await gate.promise;
          return [row(5, `new-${source}`)];
        },
      );
      const poll = await start({ sources: [...sources] });
      const first = poll();
      await poll();
      expect(execute).toHaveBeenCalledTimes(sources.length + 1);
      gate.resolve();
      await first;
      await poll();
      expect(execute).toHaveBeenCalledTimes(3 * sources.length);
      expect(execute.mock.calls.every(([opts]) => opts.hotOnly)).toBe(true);
      expect(output.map((r) => r.message)).toEqual([
        ...sources.map((s) => `base-${s}`),
        ...sources.map((s) => `new-${s}`),
      ]);
      expect(output[0].source).toBe(sources.length > 1 ? "a" : undefined);
    },
  );

  it("keeps each cursor on failure and retries the entire poll", async () => {
    const execute = spyOn(QueryAPI.prototype, "execute")
      .mockResolvedValueOnce([row(2, "a")])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([row(3, "update")])
      .mockRejectedValueOnce(new Error("unavailable"))
      .mockResolvedValueOnce([row(3, "update")])
      .mockResolvedValueOnce([row(4, "b")]);
    const poll = await start({ sources: ["a", "b"], limit: 1 });
    await poll();
    await poll();
    expect(
      execute.mock.calls.slice(2).map(([opts]) => [opts.source, opts.since, opts.limit]),
    ).toEqual([
      ["a", row(2, "").dt, 1],
      ["b", "1m", 1],
      ["a", row(2, "").dt, 1],
      ["b", "1m", 1],
    ]);
    expect(console.error).toHaveBeenCalledWith(
      expect.stringContaining("Polling error: unavailable"),
    );
    expect(output.map((r) => r.message)).toEqual(["a", "b"]);
  });
});
