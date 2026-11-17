import type { BuiltinToolName } from "@rakazo/contracts";
import { ROLE_SPECS } from "./role-catalog.prompt.js";

/** Catalog order is the order a role picker shows. */
export const ROLE_IDS = [
  "social-media",
  "designer",
  "ads-manager",
  "email-marketer",
  "web-builder",
  "copywriter",
  "customer-care",
  "analyst",
  "sales",
] as const;
export type RoleId = (typeof ROLE_IDS)[number];

/** What a goal is broken into. Closed, so the Chief can plan only what some role can make. */
export const DELIVERABLE_KINDS = [
  "social_post",
  "poster",
  "ad_campaign",
  "email_campaign",
  "landing_page",
  "article",
  "customer_reply",
  "report",
  "dashboard",
] as const;
export type DeliverableKind = (typeof DELIVERABLE_KINDS)[number];

/** What a connected app does for a role, not which app does it. */
export const APP_CAPABILITIES = [
  "email",
  "calendar",
  "social_publishing",
  "ads",
  "crm",
  "design",
  "analytics",
  "site_publishing",
  "documents",
] as const;
export type AppCapability = (typeof APP_CAPABILITIES)[number];

export interface RoleNeeds {
  tools: readonly BuiltinToolName[];
  /** A missing required app blocks the work; a missing optional one turns it into a draft to hand back. */
  apps: readonly { capability: AppCapability; required: boolean }[];
}

export interface RoleDeliverable {
  kind: DeliverableKind;
  /** What finished looks like, one line for the Chief's planning. */
  done: string;
  /** Beyond the role's baseline. */
  needs?: RoleNeeds;
}

/** A skill from a public plugin repository, pinned to a commit. */
export interface RoleSkill {
  repo: string;
  commit: string;
  name: string;
}

export interface RoleDefinition {
  id: RoleId;
  /** Bumped on any content change, like a bot template. */
  version: number;
  title: string;
  summary: string;
  /** Proposed when no model answers. */
  inDefaultTeam: boolean;
  delivers: readonly RoleDeliverable[];
  /** Baseline for every deliverable of the role. */
  needs: RoleNeeds;
  skills: readonly RoleSkill[];
  /** Written for the bot. */
  instructions: string;
}

export type RoleSpec = Omit<RoleDefinition, "id">;

export const ROLE_CATALOG: readonly RoleDefinition[] = ROLE_IDS.map((id) => ({
  id,
  ...ROLE_SPECS[id],
}));

const rolesById: ReadonlyMap<string, RoleDefinition> = new Map(
  ROLE_CATALOG.map((role) => [role.id, role]),
);

export function parseRoleId(value: string): RoleId | undefined {
  return rolesById.get(value)?.id;
}

export function findRole(id: RoleId): RoleDefinition {
  return rolesById.get(id) ?? { id, ...ROLE_SPECS[id] };
}

/**
 * Connection-catalog slugs that satisfy a capability, best first. Matched with `matchAppCatalog`,
 * so a slug that a provider spells differently still finds its entry.
 */
export const APP_CAPABILITY_SLUGS: Record<AppCapability, readonly string[]> = {
  email: ["gmail", "outlook"],
  calendar: ["googlecalendar", "outlookcalendar"],
  social_publishing: ["instagram", "facebook", "linkedin"],
  ads: ["metaads", "googleads"],
  crm: ["hubspot", "pipedrive", "salesforce"],
  design: ["canva", "figma"],
  analytics: ["googleanalytics"],
  site_publishing: ["wordpress", "webflow"],
  documents: ["googledocs", "googledrive", "notion"],
};

/** App capabilities a team works with, each once, required winning over optional, required first. */
export function teamAppCapabilities(
  roles: readonly RoleDefinition[],
): { capability: AppCapability; required: boolean }[] {
  const required = new Map<AppCapability, boolean>();
  for (const role of roles) {
    const apps = [role.needs, ...role.delivers.flatMap((item) => item.needs ?? [])].flatMap(
      (needs) => needs.apps,
    );
    for (const app of apps) {
      required.set(app.capability, (required.get(app.capability) ?? false) || app.required);
    }
  }
  const all = [...required].map(([capability, isRequired]) => ({
    capability,
    required: isRequired,
  }));
  return [...all.filter((app) => app.required), ...all.filter((app) => !app.required)];
}
