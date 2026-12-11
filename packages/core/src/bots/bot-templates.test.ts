import { BotTemplateSchema, isInlineTemplateSkill } from "@rakazo/contracts";
import { describe, expect, it } from "vitest";
import { looksLikeCredential } from "../agent-import/index.js";
import { APP_CAPABILITY_SLUGS, ROLE_CATALOG } from "../company/role-catalog.js";
import { matchFeaturedConnectorId } from "../integrations/featured-connectors.js";
import { cronFromPreset, presetFromCron } from "../routines/schedule.js";
import { extractRoutineSkillMentions } from "../skills/agent-skill.js";
import { BOT_TEMPLATES, findBotTemplate } from "./bot-templates.js";

describe("bot templates", () => {
  it("each validates strictly and has a unique id", () => {
    for (const template of BOT_TEMPLATES) {
      expect(BotTemplateSchema.parse(template)).toEqual(template);
    }
    const ids = BOT_TEMPLATES.map((template) => template.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(findBotTemplate("morning-briefing")?.name).toBe("Morning briefing");
    expect(findBotTemplate("missing")).toBeUndefined();
  });

  it("budgets public knowledge in UTF-8 across documents", () => {
    const note = { slug: "guide", content: "é".repeat(2047) };
    const template = {
      ...BOT_TEMPLATES[0],
      publicKnowledge: [note, { slug: "terms", content: "é" }],
    };
    expect(BotTemplateSchema.safeParse(template).success).toBe(true);
    expect(
      BotTemplateSchema.safeParse({
        ...template,
        publicKnowledge: [note, { slug: "terms", content: "é!" }],
      }).success,
    ).toBe(false);
  });

  it("refuses colliding knowledge paths", () => {
    const template = BOT_TEMPLATES[0];
    const note = { slug: "guide", content: "Example." };
    expect(
      BotTemplateSchema.safeParse({ ...template, publicKnowledge: [note, note] }).success,
    ).toBe(false);
  });

  it("refuses case-insensitive skill name collisions", () => {
    const references = [
      { name: "Edit", use: "While drafting." },
      { name: "edit", use: "When reviewing." },
    ];
    expect(BotTemplateSchema.safeParse({ ...BOT_TEMPLATES[0], skills: references }).success).toBe(
      false,
    );
  });

  it("budgets the skill summaries while leaving full procedures on demand", () => {
    const skill = { name: "Edit", description: "é".repeat(1000), body: "x".repeat(20_000) };
    const skills = [skill, { ...skill, name: "Review" }];
    expect(BotTemplateSchema.safeParse({ ...BOT_TEMPLATES[0], skills }).success).toBe(true);
    expect(
      BotTemplateSchema.safeParse({
        ...BOT_TEMPLATES[0],
        skills: [...skills, { ...skill, name: "Proof" }],
      }).success,
    ).toBe(false);
  });

  it("carry nothing shaped like a credential", () => {
    for (const template of BOT_TEMPLATES) {
      const texts = [
        template.sample,
        template.instructions,
        ...(template.publicKnowledge ?? []).map((entry) => entry.content),
        ...template.skills.flatMap((skill) =>
          isInlineTemplateSkill(skill) ? [skill.description, skill.body] : [skill.use],
        ),
        ...template.routines.map((routine) => routine.prompt),
      ];
      expect(texts.filter(looksLikeCredential)).toEqual([]);
    }
  });

  it("mention only their own inline skills in routines", () => {
    for (const template of BOT_TEMPLATES) {
      const names = template.skills.filter(isInlineTemplateSkill).map((skill) => skill.name);
      const mentioned = template.routines.flatMap((routine) =>
        extractRoutineSkillMentions(routine.prompt),
      );
      expect(names).toEqual(expect.arrayContaining(mentioned));
    }
  });

  it("preserve each template schedule when opened in the routine editor", () => {
    for (const template of BOT_TEMPLATES) {
      for (const cron of template.routines.flatMap((routine) => routine.crons)) {
        expect(cronFromPreset(presetFromCron(cron))).toBe(cron);
        if (template.id !== "copywriter") expect(presetFromCron(cron).freq).not.toBe("Advanced");
      }
    }
  });

  it("name apps the connection catalog knows", () => {
    const roleApps = new Set(Object.values(APP_CAPABILITY_SLUGS).flat());
    for (const app of BOT_TEMPLATES.flatMap((template) => template.apps)) {
      expect(app === "github" || roleApps.has(app) || matchFeaturedConnectorId(app) !== null).toBe(
        true,
      );
    }
  });

  it("offer a bot for every company role that reads its role skills by name", () => {
    for (const role of ROLE_CATALOG) {
      const template = findBotTemplate(role.id);
      if (role.id === "copywriter") {
        expect(template?.skills.filter(isInlineTemplateSkill)).toHaveLength(7);
        expect(template?.routines.map((routine) => routine.crons)).toEqual([["0 16 * * 5"]]);
        continue;
      }
      expect(template).toMatchObject({ name: role.title, summary: role.summary, routines: [] });
      expect(template?.skills).toEqual(role.skills.map(({ name, use }) => ({ name, use })));
      for (const skill of role.skills) {
        expect(template?.instructions).toContain(`- ${skill.name}: ${skill.use}`);
      }
    }
    expect(findBotTemplate("ads-manager")?.apps).toEqual(["metaads"]);
    expect(findBotTemplate("customer-care")?.apps).toEqual(["gmail"]);
  });
});
