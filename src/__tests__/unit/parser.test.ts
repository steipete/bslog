import { describe, expect, it } from "bun:test";
import { parseGraphQLQuery } from "../../parser/graphql";

describe("GraphQL Parser", () => {
  describe("parseGraphQLQuery", () => {
    it("should parse simple query with limit", () => {
      const query = "{ logs(limit: 100) { dt, level, message } }";
      const result = parseGraphQLQuery(query);

      expect(result.limit).toBe(100);
      expect(result.fields).toEqual(["dt", "level", "message"]);
    });

    it("should parse query with level filter", () => {
      const query = "{ logs(level: 'error', limit: 50) { * } }";
      const result = parseGraphQLQuery(query);

      expect(result.level).toBe("error");
      expect(result.limit).toBe(50);
      expect(result.fields).toBeUndefined(); // * means all fields
    });

    it("should parse query with time range", () => {
      const query = "{ logs(since: '1h', until: '30m') { dt, message } }";
      const result = parseGraphQLQuery(query);

      expect(result.since).toBe("1h");
      expect(result.until).toBe("30m");
      expect(result.fields).toEqual(["dt", "message"]);
    });

    it("should parse query with between syntax", () => {
      const query = "{ logs(between: ['2024-01-01', '2024-01-02']) { * } }";
      const result = parseGraphQLQuery(query);

      expect(result.since).toBe("2024-01-01");
      expect(result.until).toBe("2024-01-02");
    });

    it("should parse query with subsystem filter", () => {
      const query = "{ logs(subsystem: 'api') { dt, message } }";
      const result = parseGraphQLQuery(query);

      expect(result.subsystem).toBe("api");
    });

    it("should parse query with search parameter", () => {
      const query = "{ logs(search: 'database error') { * } }";
      const result = parseGraphQLQuery(query);

      expect(result.search).toBe("database error");
    });

    it("keeps commas and colons inside quoted where values", () => {
      const query = "{ logs(where: { message: \"a, b: c\", status: 'ok' }) { * } }";
      const result = parseGraphQLQuery(query);

      expect(result.where).toEqual({
        message: "a, b: c",
        status: "ok",
      });
    });

    it("should parse query with where clause", () => {
      const query = "{ logs(where: { userId: '12345', status: 'active' }) { * } }";
      const result = parseGraphQLQuery(query);

      expect(result.where).toEqual({
        userId: "12345",
        status: "active",
      });
    });

    it("keeps nested arrays and escaped quotes inside where values", () => {
      const query = String.raw`{ logs(where: { message: "say \"hello, world\": yes", nested: { tags: ["a,b", "c:d"] } }, limit: 5) { * } }`;
      const result = parseGraphQLQuery(query);
      expect(result.where).toEqual({
        message: String.raw`say \"hello, world\": yes`,
        nested: { tags: ["a,b", "c:d"] },
      });
      expect(result.limit).toBe(5);
    });

    it("should parse signed decimal and exponent where values as numbers", () => {
      const query =
        "{ logs(where: { count: 42, temp: -5, plus: +7, ratio: 3.14, delta: -2.5, big: 2.5e3, tiny: -6E-2 }) { * } }";
      const result = parseGraphQLQuery(query);

      expect(result.where).toEqual({
        count: 42,
        temp: -5,
        plus: 7,
        ratio: 3.14,
        delta: -2.5,
        big: 2500,
        tiny: -0.06,
      });
    });

    it("should keep quoted numeric where values as strings", () => {
      const query =
        "{ logs(where: { count: '42', temp: \"-5\", ratio: '3.14', big: \"2.5e3\" }) { * } }";
      const result = parseGraphQLQuery(query);

      expect(result.where).toEqual({
        count: "42",
        temp: "-5",
        ratio: "3.14",
        big: "2.5e3",
      });
    });

    it("should keep invalid numeric where values as strings", () => {
      const query =
        "{ logs(where: { leadingDecimal: .5, trailingDecimal: 1., exponent: 1e, exponentSign: 1e+, doubledSign: --1 }) { * } }";
      const result = parseGraphQLQuery(query);

      expect(result.where).toEqual({
        leadingDecimal: ".5",
        trailingDecimal: "1.",
        exponent: "1e",
        exponentSign: "1e+",
        doubledSign: "--1",
      });
    });

    it("should accept top-level integer limit values within range", () => {
      expect(parseGraphQLQuery("{ logs(limit: 1) { * } }").limit).toBe(1);
      expect(parseGraphQLQuery("{ logs(limit: 10000) { * } }").limit).toBe(10000);
      expect(parseGraphQLQuery("{ logs(limit: '25') { * } }").limit).toBe(25);
    });

    it("should reject invalid top-level limit values", () => {
      const queries = [
        "{ logs(limit: 0) { * } }",
        "{ logs(limit: -5) { * } }",
        "{ logs(limit: 1.5) { * } }",
        "{ logs(limit: 1e3) { * } }",
        "{ logs(limit: 10001) { * } }",
        "{ logs(limit: 9007199254740992) { * } }",
      ];

      for (const query of queries) {
        expect(() => parseGraphQLQuery(query)).toThrow("limit");
      }
    });

    it("should parse query with source parameter", () => {
      const query = "{ logs(source: 'production') { dt } }";
      const result = parseGraphQLQuery(query);

      expect(result.source).toBe("production");
    });

    it("should parse complex query with multiple parameters", () => {
      const query = `{ 
        logs(
          level: 'error',
          subsystem: 'payment',
          since: '1h',
          limit: 200,
          where: { environment: 'prod' }
        ) { 
          dt, 
          message, 
          stack_trace 
        }
      }`;
      const result = parseGraphQLQuery(query);

      expect(result.level).toBe("error");
      expect(result.subsystem).toBe("payment");
      expect(result.since).toBe("1h");
      expect(result.limit).toBe(200);
      expect(result.where).toEqual({ environment: "prod" });
      expect(result.fields).toEqual(["dt", "message", "stack_trace"]);
    });

    it("should handle query without parameters", () => {
      const query = "{ logs() { dt, message } }";
      const result = parseGraphQLQuery(query);

      expect(result.fields).toEqual(["dt", "message"]);
      expect(result.limit).toBeUndefined();
    });

    it("should handle query with asterisk for all fields", () => {
      const query = "{ logs(limit: 10) { * } }";
      const result = parseGraphQLQuery(query);

      expect(result.limit).toBe(10);
      expect(result.fields).toBeUndefined();
    });

    it("should throw on invalid query format", () => {
      const query = "invalid query";

      expect(() => parseGraphQLQuery(query)).toThrow("Invalid query format");
      expect(() => parseGraphQLQuery("{ logs() { dt }")).toThrow("Invalid query format");
    });

    it("should handle query with nested braces in where clause", () => {
      const query = "{ logs(where: { nested: { field: 'value' } }) { dt } }";
      const result = parseGraphQLQuery(query);

      expect(result.where).toEqual({
        nested: { field: "value" },
      });
    });

    it("should parse boolean values", () => {
      const query = "{ logs(where: { active: true, deleted: false }) { * } }";
      const result = parseGraphQLQuery(query);

      expect(result.where).toEqual({
        active: true,
        deleted: false,
      });
    });

    it("should parse numeric values", () => {
      const query = "{ logs(limit: 100, where: { count: 42 }) { * } }";
      const result = parseGraphQLQuery(query);

      expect(result.limit).toBe(100);
      expect(result.where).toEqual({ count: 42 });
    });

    it("keeps backslashes before escaped quotes in literal search text", () => {
      const query = String.raw`{ logs(search: 'user\'s data', limit: 3) { * } }`;
      expect(parseGraphQLQuery(query)).toEqual({ search: String.raw`user\'s data`, limit: 3 });
    });

    it("only applies the row limit rules at the top level", () => {
      const query = "{ logs(limit: 5, where: { limit: -2.5, nested: { limit: '001' } }) { * } }";
      expect(parseGraphQLQuery(query)).toEqual({
        limit: 5,
        where: { limit: -2.5, nested: { limit: "001" } },
      });
    });

    it("should trim whitespace from field names", () => {
      const query = "{ logs() {  dt , level , message  } }";
      const result = parseGraphQLQuery(query);

      expect(result.fields).toEqual(["dt", "level", "message"]);
    });

    it("should handle both single and double quotes", () => {
      const query1 = '{ logs(level: "error") { * } }';
      const query2 = "{ logs(level: 'error') { * } }";

      const result1 = parseGraphQLQuery(query1);
      const result2 = parseGraphQLQuery(query2);

      expect(result1.level).toBe("error");
      expect(result2.level).toBe("error");
    });
  });
});

it("rejects missing and blank log arguments, including incomplete ranges and filters", () => {
  for (const key of [
    "source",
    "since",
    "until",
    "level",
    "subsystem",
    "search",
    "limit",
    "where",
    "between",
  ]) {
    for (const value of ["", "''", "'   '"]) {
      expect(() => parseGraphQLQuery(`{ logs(${key}: ${value}) { dt } }`)).toThrow(key);
    }
  }
  expect(() => parseGraphQLQuery("{ logs() {   } }")).toThrow("field");
  for (const args of ["where: {}", "where: { user: }", "between: ['1h', '']", "between: ['1h']"]) {
    expect(() => parseGraphQLQuery(`{ logs(${args}) { * } }`)).toThrow();
  }
});
