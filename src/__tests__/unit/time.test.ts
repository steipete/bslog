import { afterEach, describe, expect, it, setSystemTime } from "bun:test";
import { formatDateTime, parseTimeString, toClickHouseDateTime } from "../../utils/time";

describe("Time Utilities", () => {
  describe("parseTimeString", () => {
    afterEach(() => setSystemTime());

    it.each([
      ["1h", "2024-01-15T09:30:00.000Z"],
      ["2d", "2024-01-13T10:30:00.000Z"],
      ["30m", "2024-01-15T10:00:00.000Z"],
      ["1w", "2024-01-08T10:30:00.000Z"],
    ])("resolves %s relative to the current time", (input, expected) => {
      setSystemTime(new Date("2024-01-15T10:30:00Z"));
      expect(parseTimeString(input).toISOString()).toBe(expected);
    });

    it("should parse ISO date strings", () => {
      const dateStr = "2024-01-15T10:30:00Z";
      const result = parseTimeString(dateStr);

      expect(result.toISOString()).toBe("2024-01-15T10:30:00.000Z");
    });

    it("should parse date-only strings", () => {
      const dateStr = "2024-01-15";
      const result = parseTimeString(dateStr);

      expect(result.toISOString().startsWith("2024-01-15")).toBe(true);
    });

    it("should throw on invalid time unit", () => {
      expect(() => parseTimeString("5x")).toThrow("Unknown time unit: x");
    });

    it("parses a ClickHouse timestamp as UTC", () => {
      const parsed = parseTimeString("2024-01-15 10:30:45.123");
      expect(parsed.toISOString()).toBe("2024-01-15T10:30:45.123Z");
      expect(toClickHouseDateTime(parsed)).toBe("2024-01-15 10:30:45");
      expect(parseTimeString("2024-01-15 10:30:45.123456").toISOString()).toBe(
        "2024-01-15T10:30:45.123Z",
      );
      expect(parseTimeString("2024-01-15 10:30:45.123456789").toISOString()).toBe(
        "2024-01-15T10:30:45.123Z",
      );
      expect(() => parseTimeString("2024-01-15 30:30:45")).toThrow("Invalid time format");
    });

    it("should throw on invalid date format", () => {
      expect(() => parseTimeString("invalid-date")).toThrow("Invalid time format: invalid-date");
    });
  });

  describe("formatDateTime", () => {
    it("should format date to readable string", () => {
      const date = new Date("2024-01-15T10:30:45.123Z");
      const result = formatDateTime(date);

      expect(result).toBe("2024-01-15 10:30:45.123");
    });
  });

  describe("toClickHouseDateTime", () => {
    it("should format date for ClickHouse", () => {
      const date = new Date("2024-01-15T10:30:45.123Z");
      const result = toClickHouseDateTime(date);

      expect(result).toBe("2024-01-15 10:30:45");
    });

    it("should pad single digit values", () => {
      const date = new Date("2024-01-05T05:05:05.000Z");
      const result = toClickHouseDateTime(date);

      expect(result).toBe("2024-01-05 05:05:05");
    });

    it("should convert local timezone dates to UTC string", () => {
      const date = new Date("2024-01-15T05:30:45.000-05:00");
      const result = toClickHouseDateTime(date);

      expect(result).toBe("2024-01-15 10:30:45");
    });
  });
});
