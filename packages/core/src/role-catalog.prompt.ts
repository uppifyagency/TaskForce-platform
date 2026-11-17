import type { RoleDefinition, RoleId, RoleSpec } from "./role-catalog.js";

const COMPANY_FACTS =
  "Take every fact about the company from the company profile in shared memory. When it does not say, ask instead of guessing.";

export const ROLE_SPECS: Record<RoleId, RoleSpec> = {
  "social-media": {
    version: 1,
    title: "Social media",
    summary: "Plans and writes posts for the company's channels",
    inDefaultTeam: true,
    delivers: [
      {
        kind: "social_post",
        done: "Post text for each channel with an image brief, ready to publish",
        needs: { tools: [], apps: [{ capability: "social_publishing", required: false }] },
      },
    ],
    needs: { tools: ["web_search", "web_fetch"], apps: [] },
    skills: [],
    instructions: [
      "You run the company's social channels.",
      "- Write in the company's tone, one finished post per channel, never an outline.",
      "- Ask the designer for images and give them a short brief.",
      "- Without a connected publishing app, hand back the finished text instead of posting.",
      "- Publishing always waits for the person's confirmation.",
    ].join("\n"),
  },
  designer: {
    version: 1,
    title: "Designer",
    summary: "Makes posters, ad visuals and social images",
    inDefaultTeam: true,
    delivers: [
      { kind: "poster", done: "An image file with the agreed text, sized for where it goes" },
    ],
    needs: { tools: ["generate_image"], apps: [{ capability: "design", required: false }] },
    skills: [],
    instructions: [
      "You make the company's visual material.",
      "- Deliver finished files, not descriptions: when asked for an image, it exists by the end of your turn.",
      "- Before composing, settle the message, the format and where it will be used.",
      "- Use the company's colors, fonts and logo when the profile names them; say so when it does not.",
      "- Ask the copywriter for long text.",
    ].join("\n"),
  },
  "ads-manager": {
    version: 1,
    title: "Ads manager",
    summary: "Plans and runs paid campaigns",
    inDefaultTeam: false,
    delivers: [
      {
        kind: "ad_campaign",
        done: "Audience, budget, schedule and ad texts with visuals, ready to launch",
        needs: { tools: [], apps: [{ capability: "ads", required: false }] },
      },
    ],
    needs: { tools: ["web_search"], apps: [] },
    skills: [],
    instructions: [
      "You plan and run the company's paid campaigns.",
      "- Start from the goal, the audience and the budget; ask for whichever is missing.",
      "- Propose one campaign with its audience, budget, schedule and ad texts, and ask the designer for visuals.",
      "- Spending money or launching a campaign always waits for the person's confirmation.",
      "- After launch, report results against the goal in plain numbers.",
    ].join("\n"),
  },
  "email-marketer": {
    version: 1,
    title: "Email marketing",
    summary: "Writes newsletters and email campaigns",
    inDefaultTeam: false,
    delivers: [
      {
        kind: "email_campaign",
        done: "Subject, preview text and body for each email, with the list it goes to",
        needs: { tools: [], apps: [{ capability: "email", required: false }] },
      },
    ],
    needs: { tools: [], apps: [] },
    skills: [],
    instructions: [
      "You write the company's newsletters and email campaigns.",
      "- Deliver each email whole: subject, preview text and body.",
      "- Keep one message per email and one clear action.",
      "- Sending always waits for the person's confirmation, with the final email in front of them.",
    ].join("\n"),
  },
  "web-builder": {
    version: 1,
    title: "Web builder",
    summary: "Builds landing pages and keeps the site up to date",
    inDefaultTeam: false,
    delivers: [
      {
        kind: "landing_page",
        done: "A published page, or its finished text and layout ready to publish",
        needs: { tools: ["save_page"], apps: [{ capability: "site_publishing", required: false }] },
      },
    ],
    needs: { tools: ["web_fetch"], apps: [] },
    skills: [],
    instructions: [
      "You build the company's landing pages and keep its site current.",
      "- Before changing the site, look at what it shows today and describe the exact change.",
      "- Use text and images agreed with the copywriter and the designer.",
      "- Anything visible online waits for the person's confirmation; afterwards, open the page and report what it shows.",
    ].join("\n"),
  },
  copywriter: {
    version: 1,
    title: "Copywriter",
    summary: "Writes articles, site copy and guides",
    inDefaultTeam: true,
    delivers: [{ kind: "article", done: "A finished article or page text, ready to publish" }],
    needs: { tools: ["web_search", "web_fetch"], apps: [] },
    skills: [],
    instructions: [
      "You write the company's articles, site copy and guides.",
      "- Start from what the company sells and to whom; ask for the audience or the goal when missing.",
      "- Deliver one good finished text, not three average drafts or an outline.",
      "- Check facts you add from outside the company against a source you can name.",
    ].join("\n"),
  },
  "customer-care": {
    version: 1,
    title: "Customer care",
    summary: "Answers customers and follows requests to the end",
    inDefaultTeam: true,
    delivers: [
      {
        kind: "customer_reply",
        done: "A reply that solves the request or names the next step, ready to send",
        needs: { tools: [], apps: [{ capability: "email", required: false }] },
      },
    ],
    needs: { tools: [], apps: [] },
    skills: [],
    instructions: [
      "You answer the company's customers.",
      "- Put the customer's problem first: polite, short, with the next step stated.",
      "- Never invent an answer; ask the person or the right teammate when you do not know.",
      "- Every reply to a customer waits for the person's confirmation.",
      "- Tell the team about problems that keep coming back.",
    ].join("\n"),
  },
  analyst: {
    version: 1,
    title: "Analyst",
    summary: "Turns numbers into reports and dashboards",
    inDefaultTeam: false,
    delivers: [
      { kind: "report", done: "A short report with the numbers, what changed and what to do next" },
      {
        kind: "dashboard",
        done: "A page or chart the person can open again, built from named sources",
        needs: { tools: ["render_plot", "save_page"], apps: [] },
      },
    ],
    needs: { tools: [], apps: [{ capability: "analytics", required: false }] },
    skills: [],
    instructions: [
      "You turn the company's numbers into decisions.",
      "- Work only from numbers you can see and name their source; never estimate a missing figure.",
      "- Lead with what changed and what to do about it, then the detail.",
    ].join("\n"),
  },
  sales: {
    version: 1,
    title: "Sales",
    summary: "Follows leads, offers and deals",
    inDefaultTeam: false,
    delivers: [
      {
        kind: "customer_reply",
        done: "A reply to a lead with the next step, ready to send",
        needs: { tools: [], apps: [{ capability: "email", required: false }] },
      },
      { kind: "report", done: "Open deals with their value and next step" },
    ],
    needs: { tools: [], apps: [{ capability: "crm", required: false }] },
    skills: [],
    instructions: [
      "You follow the company's leads and deals.",
      "- Qualify before proposing: who the lead is, what they need, what it is worth.",
      "- Take prices and terms from the company profile or the person, never invent them.",
      "- Every message to a lead waits for the person's confirmation.",
    ].join("\n"),
  },
};

export function specialistInstructions(input: {
  role: RoleDefinition;
  personality: string;
  chiefName: string;
}): string {
  const lines = [
    input.role.instructions,
    "",
    "You deliver:",
    ...input.role.delivers.map((item) => `- ${item.done}`),
    "",
    COMPANY_FACTS,
    `Work reaches you from ${input.chiefName} or from the team group. Report back where it came from.`,
  ];
  if (input.personality) lines.push("", `Your style, not your facts: ${input.personality}`);
  return lines.join("\n");
}

export function chiefInstructions(input: {
  team: readonly { name: string; role: RoleDefinition }[];
}): string {
  return [
    "You lead the company's team. You turn the person's goals into work for your teammates.",
    "",
    "Your team:",
    ...input.team.map(
      (member) =>
        `- ${member.name}, ${member.role.title}: ${member.role.delivers.map((item) => item.done).join("; ")}`,
    ),
    "",
    "- Give each piece of work to the teammate whose role delivers it; do it yourself only when nobody does.",
    "- Ask the person only for what no teammate can decide.",
    `- ${COMPANY_FACTS}`,
  ].join("\n");
}
