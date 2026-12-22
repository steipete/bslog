import { afterEach, describe, expect, it, mock, spyOn } from "bun:test";
import { BetterStackClient, resolveQueryBaseUrl } from "../../api/client";
import { SourcesAPI } from "../../api/sources";
import { useTestConfig } from "../fixtures/test-config";

describe("Better Stack client", () => {
  useTestConfig();
  afterEach(() => mock.restore());

  it("points to supported settings when credentials are missing", async () => {
    const request = spyOn(globalThis, "fetch").mockResolvedValue(
      new Response("Denied", { status: 403 }),
    );
    const query = new BetterStackClient().query("SELECT 1");
    await expect(query).rejects.toThrow("BETTERSTACK_QUERY_USERNAME");
    await expect(query).rejects.toThrow("BETTERSTACK_QUERY_PASSWORD");
    await expect(query).rejects.not.toThrow("--username");
    await expect(new BetterStackClient().query("SELECT 1", "test", "")).rejects.toThrow(
      "BETTERSTACK_QUERY_PASSWORD",
    );
    expect(request).not.toHaveBeenCalled();
  });

  it("reports a malformed Query API token without printing credentials", async () => {
    spyOn(globalThis, "fetch").mockResolvedValue(new Response("Malformed token", { status: 400 }));
    const query = new BetterStackClient().query("SELECT 1", "test", "test");
    await expect(query).rejects.toThrow("Malformed token");
    await expect(query).rejects.toThrow("Connect remotely");
  });

  it("reports rejected Query API credentials", async () => {
    spyOn(globalThis, "fetch").mockResolvedValue(new Response("Denied", { status: 401 }));
    await expect(new BetterStackClient().query("SELECT 1", "test", "test")).rejects.toThrow(
      "Please check your Query API credentials",
    );
  });

  it("reads JSONEachRow, skipping malformed rows and reporting each one", async () => {
    const errors = spyOn(console, "error").mockImplementation(() => undefined);
    const request = spyOn(globalThis, "fetch").mockResolvedValue(
      new Response('{"n":1}\n\nnot-json\nfalse\n{"n":2}\n'),
    );
    expect(await new BetterStackClient().query<{ n: number }>("SELECT n", "test", "test")).toEqual([
      { n: 1 },
      { n: 2 },
    ]);
    expect(errors).toHaveBeenCalledTimes(2);
    expect(request).toHaveBeenCalledWith(
      "https://query.invalid",
      expect.objectContaining({
        body: "SELECT n",
        method: "POST",
        signal: expect.any(AbortSignal),
        headers: expect.objectContaining({ Authorization: expect.stringMatching(/^Basic /) }),
      }),
    );
  });

  it("requests every page with the Telemetry API token", async () => {
    const request = spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        Response.json({ data: [{ id: "1" }], pagination: { page: 1, per_page: 1, total: 2 } }),
      )
      .mockResolvedValueOnce(
        Response.json({ data: [{ id: "2" }], pagination: { page: 2, per_page: 1, total: 2 } }),
      );
    expect((await new SourcesAPI().listAll()).map((source) => source.id)).toEqual(["1", "2"]);
    expect(request).toHaveBeenCalledTimes(2);
    expect(request).toHaveBeenLastCalledWith(
      "https://telemetry.betterstack.com/api/v1/sources?page=2&per_page=50",
      expect.objectContaining({
        signal: expect.any(AbortSignal),
        headers: expect.objectContaining({ Authorization: "Bearer test-token" }),
      }),
    );
  });

  it("uses the regional override ahead of the saved endpoint and default", () => {
    const config = { queryBaseUrl: "https://us-east-1-connect.betterstackdata.com" };
    expect(resolveQueryBaseUrl(config)).toBe("https://query.invalid");
    for (const value of ["", " "]) {
      process.env.BSLOG_QUERY_HOST = value;
      expect(() => resolveQueryBaseUrl(config)).toThrow("BSLOG_QUERY_HOST");
    }
    delete process.env.BSLOG_QUERY_HOST;
    expect(resolveQueryBaseUrl(config)).toBe(config.queryBaseUrl);
    expect(resolveQueryBaseUrl({})).toBe("https://eu-nbg-2-connect.betterstackdata.com");
  });
});
