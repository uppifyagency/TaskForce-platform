import type {
  CompanyDraft,
  CompanyProfile,
  CompanyRoleListing,
  CompanyTeamMember,
} from "@rakazo/contracts";
import { COMPANY_SPECIALISTS_MAX, CompanyDraftSchema } from "@rakazo/contracts";
import type { RoleId } from "./role-catalog.js";
import { findRole, parseRoleId } from "./role-catalog.js";

export const COMPANY_PROFILE_PATH = "company/profile.md";

const MEMBER_ID_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";

export function newCompanyMemberId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return Array.from(bytes, (byte) => MEMBER_ID_ALPHABET[byte % MEMBER_ID_ALPHABET.length]).join("");
}

export const canAddMember = (draft: CompanyDraft) => draft.team.length < COMPANY_SPECIALISTS_MAX;
export const canRemoveMember = (draft: CompanyDraft) => draft.team.length > 1;

/** The same draft when the team is full. */
export function addMember(draft: CompanyDraft, roleId: RoleId): CompanyDraft {
  if (!canAddMember(draft)) return draft;
  const member = {
    id: newCompanyMemberId(),
    roleId,
    name: findRole(roleId).title,
    personality: "",
  };
  return { ...draft, team: [...draft.team, member] };
}

/** The same draft for the last member: a group needs the Chief and one more. */
export function removeMember(draft: CompanyDraft, memberId: string): CompanyDraft {
  if (!canRemoveMember(draft)) return draft;
  return { ...draft, team: draft.team.filter((member) => member.id !== memberId) };
}

export function updateMember(
  draft: CompanyDraft,
  memberId: string,
  change: Partial<Pick<CompanyTeamMember, "name" | "roleId" | "personality">>,
): CompanyDraft {
  return {
    ...draft,
    team: draft.team.map((member) => (member.id === memberId ? { ...member, ...change } : member)),
  };
}

export function updateProfile(
  draft: CompanyDraft,
  change: Partial<Pick<CompanyProfile, "name" | "summary">>,
): CompanyDraft {
  return { ...draft, profile: { ...draft.profile, ...change } };
}

/** The first catalog role nobody has yet, else the first role. */
export function nextRole(
  draft: CompanyDraft,
  roles: readonly CompanyRoleListing[],
): RoleId | undefined {
  const taken = new Set(draft.team.map((member) => member.roleId));
  const role = roles.find((item) => !taken.has(item.id)) ?? roles[0];
  return role ? parseRoleId(role.id) : undefined;
}

/** What confirm accepts: the wire shape, and every member in a catalog role. */
export function readyDraft(draft: unknown): CompanyDraft | undefined {
  const parsed = CompanyDraftSchema.safeParse(draft);
  if (!parsed.success) return undefined;
  return parsed.data.team.every((member) => parseRoleId(member.roleId)) ? parsed.data : undefined;
}
