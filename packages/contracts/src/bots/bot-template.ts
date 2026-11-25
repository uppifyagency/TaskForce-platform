import * as z from "zod";
import {
  BOT_DESCRIPTION_MAX_LENGTH,
  BOT_INSTRUCTIONS_MAX_LENGTH,
  BOT_NAME_MAX_LENGTH,
  BotSchema,
} from "./bot.js";

const slug = z
  .string()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
  .max(64);

// Words a routine can mention as `@Name`.
const skillName = z
  .string()
  .regex(/^[A-Za-z][\w-]*(?: [A-Za-z][\w-]*){0,5}$/)
  .max(64);

/** Written to the Space as the bot's own skill. */
const InlineTemplateSkillSchema = z.strictObject({
  name: skillName,
  description: z.string().min(1).max(2000),
  body: z.string().min(1).max(20_000),
});
export type InlineTemplateSkill = z.infer<typeof InlineTemplateSkillSchema>;

/** A role skill the server reads on demand through `skill_read`; nothing is written. */
const RoleTemplateSkillSchema = z.strictObject({
  name: skillName,
  /** When to open it, one short line. */
  use: z.string().min(1).max(200),
});

export type BotTemplateSkill = InlineTemplateSkill | z.infer<typeof RoleTemplateSkillSchema>;

export function isInlineTemplateSkill(skill: BotTemplateSkill): skill is InlineTemplateSkill {
  return "body" in skill;
}

// Names and descriptions are present every turn. Skill bodies are read on demand.
const TEMPLATE_SKILL_SUMMARY_BYTES = 4096;
// A small part of the 32 KiB durable memory prompt, leaving room for the recipient's notes.
const TEMPLATE_KNOWLEDGE_BYTES = 4096;

const PublicKnowledgeSchema = z
  .array(
    z.strictObject({
      slug,
      content: z
        .string()
        .max(TEMPLATE_KNOWLEDGE_BYTES, { abort: true })
        .refine((text) => text.trim().length > 0, "Knowledge content cannot be blank."),
    }),
  )
  .max(28, { abort: true })
  .refine(
    (entries) => new Set(entries.map((entry) => entry.slug)).size === entries.length,
    "Knowledge entries need distinct slugs.",
  )
  .refine(
    (entries) =>
      new TextEncoder().encode(entries.map((entry) => entry.content).join("")).byteLength <=
      TEMPLATE_KNOWLEDGE_BYTES,
    `Public knowledge must fit within ${TEMPLATE_KNOWLEDGE_BYTES} UTF-8 bytes combined.`,
  );

/** Reviewed public content only. Bot and Space documents are never copied into a template. */
export const BotTemplateSchema = z.strictObject({
  id: slug,
  /** Bumped on any content change, so a create from an older preview is refused. */
  version: z.number().int().positive(),
  name: z.string().min(1).max(BOT_NAME_MAX_LENGTH),
  /** One line. */
  summary: z.string().min(1).max(120),
  /** Markdown: an example of what the bot sends, shown before anything is created. */
  sample: z.string().min(1).max(2000),
  description: z.string().max(BOT_DESCRIPTION_MAX_LENGTH),
  instructions: z.string().min(1).max(BOT_INSTRUCTIONS_MAX_LENGTH),
  /** Notes authored for publication. The installer assigns their bot scope and paths. */
  publicKnowledge: PublicKnowledgeSchema.optional(),
  skills: z
    .array(z.union([InlineTemplateSkillSchema, RoleTemplateSkillSchema]))
    .max(20, { abort: true })
    .refine(
      (skills) => new Set(skills.map((skill) => skill.name.toLowerCase())).size === skills.length,
      "Template skill names must be distinct.",
    )
    .refine(
      (skills) =>
        new TextEncoder().encode(
          skills
            .map(
              (skill) =>
                `- ${skill.name}: ${isInlineTemplateSkill(skill) ? skill.description : skill.use}`,
            )
            .join("\n"),
        ).byteLength <= TEMPLATE_SKILL_SUMMARY_BYTES,
      `Template skill summaries must fit within ${TEMPLATE_SKILL_SUMMARY_BYTES} UTF-8 bytes combined.`,
    ),
  routines: z
    .array(
      z.strictObject({
        name: z.string().min(1).max(80),
        prompt: z.string().min(1).max(4000),
        crons: z.array(z.string().min(1)).min(1).max(5),
      }),
    )
    .max(5),
  /** Connection catalog slugs; the bot asks for any that are missing and works without them. */
  apps: z.array(slug).max(6),
});
export type BotTemplate = z.infer<typeof BotTemplateSchema>;

export const BotTemplateListingSchema = BotTemplateSchema.extend({
  /** The bot an earlier create made, while it exists. */
  botId: z.string().nullable(),
});
export type BotTemplateListing = z.infer<typeof BotTemplateListingSchema>;

export const CreateBotFromTemplateInput = z.strictObject({
  templateId: slug,
  /** The version the user saw. */
  version: z.number().int().positive(),
  /** The bot's name as the preview showed it, in the user's language. */
  name: z.string().trim().min(1).max(BOT_NAME_MAX_LENGTH).optional(),
});

export const CreateBotFromTemplateOutput = z.object({
  bot: BotSchema,
  /** False when the template's bot already existed and was returned instead. */
  created: z.boolean(),
});

/** Import keys a template's bot is recorded under; agent imports cannot use them. */
export const BOT_TEMPLATE_IMPORT_KEY_PREFIX = "template:";

/** Sent as the error's `data.reason` when the template changed after it was shown. */
export const BOT_TEMPLATE_CHANGED = "template_changed";

export function isBotTemplateChanged(error: unknown): boolean {
  const data = error && typeof error === "object" && "data" in error ? error.data : undefined;
  return Boolean(
    data && typeof data === "object" && "reason" in data && data.reason === BOT_TEMPLATE_CHANGED,
  );
}
