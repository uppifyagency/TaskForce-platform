import type { CompanyDraft } from "@rakazo/contracts";
import { COMPANY_SPECIALISTS_MAX, CompanyMemberIdSchema } from "@rakazo/contracts";
import { describe, expect, it } from "vitest";
import {
  addMember,
  newCompanyMemberId,
  readyDraft,
  removeMember,
  updateMember,
  updateProfile,
} from "./company-draft.js";

const draft: CompanyDraft = {
  profile: {
    name: "Acme Bakery",
    summary: "A family bakery in the old town since 1952.",
    industry: "",
    audience: "",
    tone: "",
    uncertainties: [],
  },
  team: [{ id: "member01", roleId: "designer", name: "Ada", personality: "" }],
};

describe("company draft rules", () => {
  it("makes member ids the contract accepts", () => {
    const ids = new Set(Array.from({ length: 50 }, newCompanyMemberId));
    expect(ids.size).toBe(50);
    for (const id of ids) expect(CompanyMemberIdSchema.parse(id)).toBe(id);
  });

  it("adds teammates up to the group limit and keeps the last one", () => {
    let full = draft;
    for (let i = 0; i < 20; i += 1) full = addMember(full, "copywriter");
    expect(full.team).toHaveLength(COMPANY_SPECIALISTS_MAX);
    expect(full.team.at(-1)).toMatchObject({ roleId: "copywriter", name: "Copywriter" });
    expect(readyDraft(full)).toEqual(full);

    expect(removeMember(draft, "member01")).toBe(draft);
    expect(removeMember(full, "member01").team).toHaveLength(COMPANY_SPECIALISTS_MAX - 1);
  });

  it("edits one member and the profile", () => {
    const edited = updateProfile(updateMember(draft, "member01", { name: "Bea" }), {
      name: "Acme",
    });
    expect(edited.team[0]!.name).toBe("Bea");
    expect(edited.profile.name).toBe("Acme");
  });

  it("refuses a draft confirm cannot build", () => {
    expect(readyDraft(draft)).toEqual(draft);
    expect(readyDraft(updateMember(draft, "member01", { roleId: "astronaut" }))).toBeUndefined();
    expect(readyDraft(updateMember(draft, "member01", { name: "A" }))).toBeUndefined();
    expect(readyDraft({ ...draft, team: [] })).toBeUndefined();
    const twice = { ...draft, team: [...draft.team, ...draft.team] };
    expect(readyDraft(twice)).toBeUndefined();
  });
});
