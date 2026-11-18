import type { BotTemplate } from "@rakazo/contracts";
import type { RoleDefinition, RoleId } from "../company/role-catalog.js";
import {
  APP_CAPABILITY_SLUGS,
  ROLE_CATALOG,
  teamAppCapabilities,
} from "../company/role-catalog.js";
import { roleBotInstructions } from "../company/role-catalog.prompt.js";

const ROLE_SAMPLES: Record<RoleId, string> = {
  "social-media": [
    "**LinkedIn**",
    "We cut onboarding from two weeks to two days. Here is what we stopped doing.",
    "",
    "**Instagram**",
    "Two days, not two weeks. Swipe for the three steps we dropped.",
    "",
    "Image brief sent to the designer. Ready to publish when you say so.",
  ].join("\n"),
  designer: [
    "**Poster for the spring sale, 1080×1350**",
    "",
    "- Headline: Spring sale, 30% off everything",
    "- Your logo bottom right, brand green background",
    "",
    "File attached. Want a square version for the feed?",
  ].join("\n"),
  "ads-manager": [
    "**Campaign: spring sale leads**",
    "",
    "- Audience: women 25 to 44 within 20 km of the shop",
    "- Budget: €15 a day for 14 days",
    "- Three ad texts and two visuals, ready for review",
    "",
    "Nothing goes live until you confirm.",
  ].join("\n"),
  "email-marketer": [
    "**Subject:** Your spring checklist is here",
    "**Preview:** Five minutes, five fixes before the busy season",
    "",
    "Hi Anna, spring is our busiest month, so we put together...",
    "",
    "Goes to: newsletter subscribers. Ready to schedule.",
  ].join("\n"),
  "web-builder": [
    "**Landing page: free consultation**",
    "",
    "1. Hero: Book a free 20-minute consultation",
    "2. Three benefits with icons",
    "3. Two customer quotes",
    "4. Form: name, email, preferred day",
    "",
    "Page text and layout ready to publish.",
  ].join("\n"),
  copywriter: [
    "**How to choose a family dentist: 5 questions to ask**",
    "",
    "Choosing a dentist is easy until you need one on a Saturday. Before you book, ask...",
    "",
    "1,100 words, with a title and meta description for search. Ready to publish.",
  ].join("\n"),
  "customer-care": [
    "**Reply to Marco, order #4821**",
    "",
    "Hi Marco, sorry the parcel is late. It left our warehouse on Monday and the courier",
    "now expects to deliver it on Thursday. Here is the tracking link...",
    "",
    "Ready to send.",
  ].join("\n"),
  analyst: [
    "**Last week**",
    "",
    "- Site visits: 3,240, up 12%",
    "- Leads: 41, up 5",
    "- Cost per lead: €8.40, down from €9.10",
    "",
    "Most new leads came from the spring post. Worth boosting it?",
  ].join("\n"),
  sales: [
    "**Open deals**",
    "",
    "- Rossi Srl, €4,800: send the revised offer by Friday",
    "- Bianchi & Co, €2,100: call back after their board meeting",
    "",
    "Draft reply to the new lead from the website is ready.",
  ].join("\n"),
};

/** One app per capability the role works with, the catalog's best match first. */
function roleApps(role: RoleDefinition): string[] {
  return teamAppCapabilities([role]).flatMap(({ capability }) =>
    APP_CAPABILITY_SLUGS[capability].slice(0, 1),
  );
}

/** Derived content has no one to bump its version, so the version follows the content. */
function contentVersion(content: Omit<BotTemplate, "version">): number {
  let hash = 0x811c9dc5;
  for (const char of JSON.stringify(content)) {
    hash = Math.imul(hash ^ char.charCodeAt(0), 0x01000193);
  }
  return (hash >>> 1) + 1;
}

function roleTemplate(role: RoleDefinition): BotTemplate {
  const content = {
    id: role.id,
    name: role.title,
    summary: role.summary,
    sample: ROLE_SAMPLES[role.id],
    description: role.summary,
    instructions: roleBotInstructions(role),
    skills: role.skills.map((skill) => ({ name: skill.name, use: skill.use })),
    routines: [],
    apps: roleApps(role),
  };
  return { ...content, version: contentVersion(content) };
}

/** A bot for each company role, the same in every account. */
export const ROLE_TEMPLATES: readonly BotTemplate[] = ROLE_CATALOG.map(roleTemplate);
