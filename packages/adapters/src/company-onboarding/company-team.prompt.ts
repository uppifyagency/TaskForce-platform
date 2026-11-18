import type { CompanyProfile } from "@rakazo/contracts";

export const COMPANY_PROFILE_PATH = "company/profile.md";
/** Well under what a bot's own shared-memory save may write, so a bot can rewrite it whole. */
const COMPANY_PROFILE_MAX_CHARS = 3_500;

/**
 * The shared memory document confirm writes once, from only what the person saw and could edit,
 * so no page text reaches every bot unread. Memory owns it from then on: people edit it in
 * Settings, bots may update it, and its history keeps every earlier text.
 */
export function companyProfileDocument(input: { profile: CompanyProfile; websiteUrl: string }) {
  const { profile } = input;
  const text = [`# ${profile.name}`, "", profile.summary, "", `Website: ${input.websiteUrl}`];
  return text.join("\n").slice(0, COMPANY_PROFILE_MAX_CHARS);
}

/** The Chief's first turn once the team exists: the hidden prompt of a `created` run. */
export function teamReadyPrompt(input: {
  userName: string;
  team: readonly { name: string; title: string }[];
}): string {
  const byName = input.userName ? ` ${input.userName} by first name` : " them";
  return [
    "The team was just set up from the company's website and description. You lead it.",
    `Your teammates: ${input.team.map((member) => `${member.name} (${member.title})`).join(", ")}.`,
    `Call ask_user right away, with no text before it. Its question greets${byName} in a few words, says the team is ready, and asks what their first goal is, with two to four short example goals that fit this company, never a stock list. They can also type their own answer.`,
    "Do not change your profile.",
  ].join("\n");
}
