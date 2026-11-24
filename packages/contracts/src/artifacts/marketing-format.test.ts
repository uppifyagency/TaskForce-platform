import { describe, expect, it } from "vitest";
import { costPerResult, formatCount, formatMoney, majorUnits } from "./marketing-format.js";

describe("marketing formatting", () => {
  it("reads minor units in the currency's own digits", () => {
    expect(majorUnits(123_456, "EUR")).toBe(1234.56);
    expect(majorUnits(1234, "JPY")).toBe(1234);
  });

  it("formats money in the person's locale and the row's currency", () => {
    expect(formatMoney(123_456, "EUR", "en")).toBe("€1,234.56");
    expect(formatMoney(1_234_567, "EUR", "de").replace(/\s/g, " ")).toBe("12.345,67 €");
    expect(formatMoney(123_456, "USD", "en", { whole: true })).toBe("$1,235");
  });

  it("formats counts with the locale's grouping", () => {
    expect(formatCount(12_345, "en")).toBe("12,345");
    expect(formatCount(12_345, "de")).toBe("12.345");
  });

  it("has no cost per result without results", () => {
    expect(costPerResult({ spend: 1000, results: 0 })).toBeNull();
    expect(costPerResult({ spend: 1000, results: 3 })).toBe(333);
  });
});
