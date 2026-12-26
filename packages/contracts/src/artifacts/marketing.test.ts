import { expect, it } from "vitest";
import { MonthSchema, monthLabel, pickableMonths, shiftMonth } from "./marketing.js";

it("shifts months across year ends", () => {
  expect(shiftMonth("2026-01", -1)).toBe("2025-12");
  expect(shiftMonth("2026-12", 1)).toBe("2027-01");
  expect(shiftMonth("2026-11", -12)).toBe("2025-11");
});

it("offers the current month first and a year back", () => {
  const months = pickableMonths("2026-02");
  expect(months).toHaveLength(12);
  expect(months.slice(0, 3)).toEqual(["2026-02", "2026-01", "2025-12"]);
  expect(months.at(-1)).toBe("2025-03");
});

it("accepts only real months", () => {
  expect(MonthSchema.safeParse("2026-11").success).toBe(true);
  for (const bad of ["2026-13", "2026-00", "0050-01", "2026-1", "2026-11-01"])
    expect(MonthSchema.safeParse(bad).success).toBe(false);
});

it("names a month in the reader's language", () => {
  expect(monthLabel("2026-11", "en-US")).toBe("November 2026");
});
