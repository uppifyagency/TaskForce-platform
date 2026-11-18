import { BotTemplateSchema, isInlineTemplateSkill } from "@rakazo/contracts";
import { describe, expect, it } from "vitest";
import { looksLikeCredential } from "../agent-import/index.js";
import { APP_CAPABILITY_SLUGS, ROLE_CATALOG } from "../company/role-catalog.js";
import { matchFeaturedConnectorId } from "../integrations/featured-connectors.js";
import { presetFromCron } from "../routines/schedule.js";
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

  it("carry nothing shaped like a credential", () => {
    for (const template of BOT_TEMPLATES) {
      const texts = [
        template.sample,
        template.instructions,
        ...template.skills.flatMap((skill) =>
          isInlineTemplateSkill(skill) ? [skill.description, skill.body] : [skill.use],
        ),
        ...template.routines.map((routine) => routine.prompt),
      ];
      expect(texts.filter(looksLikeCredential)).toEqual([]);
    }
  });

  it("mention only their own skills, and every skill they write is used by a routine", () => {
    for (const template of BOT_TEMPLATES) {
      const names = template.skills.filter(isInlineTemplateSkill).map((skill) => skill.name);
      const mentioned = template.routines.flatMap((routine) =>
        extractRoutineSkillMentions(routine.prompt),
      );
      expect(new Set(mentioned)).toEqual(new Set(names));
    }
  });

  it("use schedules the routine editor shows without Advanced", () => {
    for (const template of BOT_TEMPLATES) {
      for (const cron of template.routines.flatMap((routine) => routine.crons)) {
        expect(presetFromCron(cron).freq).not.toBe("Advanced");
      }
    }
  });

  it("name apps the connection catalog knows", () => {
    // Featured apps match by alias; the code host and role apps are matched by their own slug.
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
