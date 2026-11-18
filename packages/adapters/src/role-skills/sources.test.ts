import { readFileSync } from "node:fs";
import { findSkillByName } from "@rakazo/core";
import { ROLE_CATALOG, ROLE_SKILLS } from "@rakazo/core/company";
import { describe, expect, it } from "vitest";
import { previewPluginInstall } from "../integrations/plugin-connectors.js";
import { BUILTIN_AGENT_SKILLS } from "../tools/builtin-skills.prompt.js";
import { pinnedSkillSource } from "./sources.js";

const PINS_FILE = "./role-skill-pins.json";

interface PinRecord {
  skills: { name: string; files: string[] }[];
  skipped: string[];
  builtinNames: string[];
}

describe("role skill sources", () => {
  it("gives each declared name one source and no built-in skill's name", () => {
    const sources = new Map<string, Set<string>>();
    for (const skill of ROLE_CATALOG.flatMap((role) => role.skills)) {
      sources.set(skill.name, (sources.get(skill.name) ?? new Set()).add(skill.source));
    }
    expect([...sources].filter(([, ids]) => ids.size > 1)).toEqual([]);
    expect(
      ROLE_SKILLS.filter((skill) => findSkillByName(BUILTIN_AGENT_SKILLS, skill.name)),
    ).toEqual([]);
  });

  it("pins every source to a full commit id, which the importer checks, never a movable ref", () => {
    for (const skill of ROLE_SKILLS)
      expect(pinnedSkillSource(skill)).toMatch(/@[a-f0-9]{40}#[^#]+$/);
  });

  it("has a real load of every declared skill at its pinned commit", () => {
    const pins = JSON.parse(readFileSync(new URL(PINS_FILE, import.meta.url), "utf8")) as Record<
      string,
      PinRecord
    >;
    for (const skill of ROLE_SKILLS) {
      const pin = pins[pinnedSkillSource(skill)];
      expect(pin, pinnedSkillSource(skill)).toMatchObject({
        skills: [{ name: skill.name }],
        skipped: [],
        builtinNames: [],
      });
    }
  });

  it.runIf(process.env.VERIFY_SKILL_PINS === "1")(
    "loads every pinned source through the importer",
    { timeout: 600_000 },
    async () => {
      const pins: Record<string, PinRecord> = {};
      for (const skill of ROLE_SKILLS) {
        const plugin = await previewPluginInstall({ source: pinnedSkillSource(skill) });
        // A skill that reaches into its plugin's other folders arrives without those files.
        for (const entry of plugin.skills) expect(entry.content).not.toMatch(/PLUGIN_ROOT/);
        pins[pinnedSkillSource(skill)] = {
          skills: plugin.skills.map((entry) => ({
            name: entry.name,
            files: Object.keys(entry.files ?? {}).sort(),
          })),
          skipped: plugin.skipped.map((entry) => entry.name),
          builtinNames: plugin.builtinNames,
        };
      }
      const sorted = Object.fromEntries(
        Object.entries(pins).sort(([a], [b]) => a.localeCompare(b)),
      );
      await expect(`${JSON.stringify(sorted, null, 2)}\n`).toMatchFileSnapshot(PINS_FILE);
    },
  );
});
