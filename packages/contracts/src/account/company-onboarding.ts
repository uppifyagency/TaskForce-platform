import * as z from "zod";
import { BOT_NAME_MAX_LENGTH } from "../bots/bot.js";
import { Id } from "../ids.js";
import { GROUP_MEMBER_MAX } from "../spaces/groups.js";

export const COMPANY_DESCRIPTION_MIN = 20;
export const COMPANY_DESCRIPTION_MAX = 2000;
export const COMPANY_WEBSITE_MAX = 2048;
/** The Chief and the specialists share one group. */
export const COMPANY_SPECIALISTS_MAX = GROUP_MEMBER_MAX - 1;
export const COMPANY_MEMBER_NAME_MIN = 2;
export const COMPANY_PERSONALITY_MAX = 500;
export const COMPANY_NAME_MAX = 160;
export const COMPANY_SUMMARY_MIN = 20;
export const COMPANY_SUMMARY_MAX = 2000;

export const CompanyInputSchema = z.object({
  /** The scheme is optional; the server refuses anything but http(s). */
  websiteUrl: z.string().trim().min(1).max(COMPANY_WEBSITE_MAX),
  description: z.string().trim().min(COMPANY_DESCRIPTION_MIN).max(COMPANY_DESCRIPTION_MAX),
  /** The app's language tag; the proposal is written in it. */
  language: z.string().min(2).max(35),
});
export type CompanyInput = z.infer<typeof CompanyInputSchema>;

export const CompanyProfileSchema = z.object({
  name: z.string().trim().min(1).max(COMPANY_NAME_MAX),
  summary: z.string().trim().min(COMPANY_SUMMARY_MIN).max(COMPANY_SUMMARY_MAX),
});
export type CompanyProfile = z.infer<typeof CompanyProfileSchema>;

export const CompanyMemberIdSchema = z.string().regex(/^[a-z0-9]{6,24}$/);

export const CompanyTeamMemberSchema = z.object({
  /** Part of the bot's idempotency key, so the same member is the same bot on every confirm. */
  id: CompanyMemberIdSchema,
  /** A role catalog id; the server refuses one the catalog lacks. */
  roleId: z.string().max(64),
  name: z.string().trim().min(COMPANY_MEMBER_NAME_MIN).max(BOT_NAME_MAX_LENGTH),
  personality: z.string().trim().max(COMPANY_PERSONALITY_MAX),
});
export type CompanyTeamMember = z.infer<typeof CompanyTeamMemberSchema>;

export const CompanyDraftSchema = z.object({
  profile: CompanyProfileSchema,
  team: z
    .array(CompanyTeamMemberSchema)
    .min(1)
    .max(COMPANY_SPECIALISTS_MAX)
    .refine((team) => new Set(team.map((member) => member.id)).size === team.length, {
      message: "Member ids must be unique",
    }),
});
export type CompanyDraft = z.infer<typeof CompanyDraftSchema>;

export const CompanyRoleListingSchema = z.object({
  id: z.string(),
  title: z.string(),
  summary: z.string(),
});
export type CompanyRoleListing = z.infer<typeof CompanyRoleListingSchema>;

const submitted = { websiteUrl: z.string(), description: z.string() };

export const CompanyOnboardingSchema = z.discriminatedUnion("status", [
  /** Off on this server, or the Space already has bots and never started one. */
  z.object({ status: z.literal("not_offered") }),
  z.object({ status: z.literal("empty") }),
  z.object({ status: z.literal("reading"), ...submitted }),
  /** The connected model refused the call. */
  z.object({ status: z.literal("failed"), ...submitted }),
  z.object({
    status: z.literal("proposed"),
    ...submitted,
    /** Confirm sends it back, so a draft for a replaced submission is refused. */
    analysisId: Id,
    draft: CompanyDraftSchema,
    roles: z.array(CompanyRoleListingSchema),
  }),
  z.object({ status: z.literal("confirming") }),
  /** The accepted draft is final, so confirm makes this same team again. */
  z.object({ status: z.literal("confirm_failed"), analysisId: Id, draft: CompanyDraftSchema }),
  z.object({ status: z.literal("confirmed"), chiefBotId: Id, groupId: Id }),
]);
export type CompanyOnboarding = z.infer<typeof CompanyOnboardingSchema>;

export const ConfirmCompanyInputSchema = z.object({
  analysisId: Id,
  draft: CompanyDraftSchema,
});
export type ConfirmCompanyInput = z.infer<typeof ConfirmCompanyInputSchema>;
