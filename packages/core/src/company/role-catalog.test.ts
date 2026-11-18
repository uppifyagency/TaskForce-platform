import { BOT_INSTRUCTIONS_MAX_LENGTH } from "@rakazo/contracts";
import { describe, expect, it } from "vitest";
import {
  DELIVERABLE_KINDS,
  findRole,
  parseRoleId,
  ROLE_CATALOG,
  ROLE_SKILLS,
  roleAppStatus,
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

  it("names a specialist's skills in its instructions, and the Chief's none", () => {
    const copywriter = specialistInstructions({
      role: findRole("copywriter"),
      personality: "",
      chiefName: "Ada",
    });
    expect(copywriter).toContain("call skill_read with its name");
    expect(copywriter).toContain("- neville-copywriting: headlines, subject lines and sales copy");
    const analyst = specialistInstructions({
      role: findRole("analyst"),
      personality: "",
      chiefName: "Ada",
    });
    expect(analyst).not.toContain("skill_read");
    const team = ROLE_CATALOG.map((role) => ({ name: "Ada", role }));
    expect(chiefInstructions({ team })).not.toContain("skill_read");
  });

  it("has the Web builder deliver a landing page through save_page", () => {
    const text = specialistInstructions({
      role: findRole("web-builder"),
      personality: "",
      chiefName: "Ada",
    });
    expect(text).toContain("save_page");
  });

  it("declares each role skill once", () => {
    const names = ROLE_SKILLS.map((skill) => skill.name);
    expect(new Set(names).size).toBe(names.length);
    expect(names).toEqual(
      expect.arrayContaining(ROLE_CATALOG.flatMap((role) => role.skills.map((s) => s.name))),
    );
  });

  it("lists a team's apps once each, required first", () => {
    const apps = teamAppCapabilities([
      findRole("customer-care"),
      findRole("sales"),
      {
        ...findRole("analyst"),
        needs: { apps: [{ capability: "email", required: true }] },
      },
    ]);
    expect(apps).toEqual([
      { capability: "email", required: true },
      { capability: "crm", required: false },
    ]);
  });

  it("matches a connected app to the capability it covers, whatever its spelling", () => {
    expect(roleAppStatus(findRole("sales"), ["Google_Calendar", "HubSpot", "gmail"])).toEqual([
      { capability: "crm", connectedSlug: "hubspot" },
      { capability: "email", connectedSlug: "gmail" },
    ]);
    expect(roleAppStatus(findRole("social-media"), ["gmail"])).toEqual([
      { capability: "social_publishing", connectedSlug: undefined },
    ]);
    expect(roleAppStatus(findRole("copywriter"), ["gmail"])).toEqual([]);
  });
});
