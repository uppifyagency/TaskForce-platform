import { APP_CAPABILITY_SLUGS, findRole, ROLE_CATALOG, roleAppStatus } from "@rakazo/core/company";
import { describe, expect, it } from "vitest";
import { roleAppsInstruction } from "./run-instructions.prompt.js";

describe("roleAppsInstruction", () => {
  const sales = (connected: string[]) =>
    roleAppsInstruction(roleAppStatus(findRole("sales"), connected));

  it("adds nothing for a role that works with no app", () => {
    expect(roleAppsInstruction(roleAppStatus(findRole("copywriter"), ["gmail"]))).toBeUndefined();
  });

  it("asks for a draft and a connection when no app is connected", () => {
    expect(sales([])).toBe(
      "Apps your role works with: crm not connected (hubspot, pipedrive, salesforce); email not connected (gmail, outlook). For work that needs one that is not connected, hand back the finished draft, say it is not published or sent yet, and offer to connect one of its apps.",
    );
  });

  it("names the connected app and keeps the draft rule for the rest", () => {
    expect(sales(["gmail"])).toBe(
      "Apps your role works with: crm not connected (hubspot, pipedrive, salesforce); email connected (gmail). For work that needs one that is not connected, hand back the finished draft, say it is not published or sent yet, and offer to connect one of its apps. Use a connected one for the work, and publish or send through it only once the person confirms.",
    );
  });

  it("offers to publish when every app is connected", () => {
    expect(sales(["pipedrive", "outlook"])).toBe(
      "Apps your role works with: crm connected (pipedrive); email connected (outlook). Use a connected one for the work, and publish or send through it only once the person confirms.",
    );
  });

  it("stays within the per-run prompt budget for every role", () => {
    for (const role of ROLE_CATALOG) {
      const first = roleAppStatus(role, []).map(
        ({ capability }) => APP_CAPABILITY_SLUGS[capability][0]!,
      );
      for (const connected of [[], first, first.slice(0, 1)]) {
        expect(roleAppsInstruction(roleAppStatus(role, connected))?.length ?? 0).toBeLessThan(600);
      }
    }
  });
});
