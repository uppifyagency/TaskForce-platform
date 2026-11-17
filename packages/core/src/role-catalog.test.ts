import { BOT_INSTRUCTIONS_MAX_LENGTH } from "@rakazo/contracts";
import { describe, expect, it } from "vitest";
import {
  DELIVERABLE_KINDS,
  findRole,
  parseRoleId,
  ROLE_CATALOG,
  teamAppCapabilities,
} from "./role-catalog.js";
import { chiefInstructions, specialistInstructions } from "./role-catalog.prompt.js";

describe("role catalog", () => {
  it("has some role for every deliverable", () => {
    const delivered = new Set(ROLE_CATALOG.flatMap((role) => role.delivers.map((d) => d.kind)));
    expect([...DELIVERABLE_KINDS].filter((kind) => !delivered.has(kind))).toEqual([]);
  });

  it("proposes a default team that fits a group with the Chief", () => {
    const defaults = ROLE_CATALOG.filter((role) => role.inDefaultTeam);
    expect(defaults.length).toBeGreaterThanOrEqual(1);
    expect(defaults.length).toBeLessThanOrEqual(9);
  });

  it("installs no skills yet", () => {
    expect(ROLE_CATALOG.flatMap((role) => role.skills)).toEqual([]);
  });

  it("accepts only catalog ids", () => {
    expect(parseRoleId("designer")).toBe("designer");
    expect(parseRoleId("chief")).toBeUndefined();
    expect(findRole("designer").title).toBe("Designer");
  });

  it("keeps the longest rendered instructions within the bot limit", () => {
    const personality = "x".repeat(500);
    for (const role of ROLE_CATALOG) {
      const text = specialistInstructions({ role, personality, chiefName: "x".repeat(80) });
      expect(text.length).toBeLessThan(BOT_INSTRUCTIONS_MAX_LENGTH);
      expect(text).toContain(personality);
    }
    const team = ROLE_CATALOG.map((role) => ({ name: "x".repeat(80), role }));
    expect(chiefInstructions({ team }).length).toBeLessThan(BOT_INSTRUCTIONS_MAX_LENGTH);
  });

  it("lists a team's apps once each, required first", () => {
    const apps = teamAppCapabilities([
      findRole("customer-care"),
      findRole("sales"),
      {
        ...findRole("analyst"),
        needs: { tools: [], apps: [{ capability: "email", required: true }] },
      },
    ]);
    expect(apps).toEqual([
      { capability: "email", required: true },
      { capability: "crm", required: false },
    ]);
  });
});
