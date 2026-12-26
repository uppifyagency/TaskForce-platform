import { describe, expect, it } from "vitest";
import {
  botIntroPrompt,
  mcpConnectedPrompt,
  roleTemplateFirstPrompt,
} from "./hidden-turns.prompt.js";

describe("hidden turn prompts", () => {
  it("includes ask_user and update_bot guidance unless disabled", () => {
    const enabled = botIntroPrompt({ userName: "Ada", spaceName: "Ops", disabledBuiltinTools: [] });
    expect(enabled).toContain("Ada made you.");
    expect(enabled).toContain('team space is called "Ops"');
    expect(enabled).toContain("ask_user");
    expect(enabled).toContain("update_bot");

    const disabled = botIntroPrompt({
      userName: "",
      spaceName: null,
      disabledBuiltinTools: ["ask_user", "update_bot"],
    });
    expect(disabled).not.toContain("ask_user");
    expect(disabled).not.toContain("update_bot");
  });

  it("includes signup survey context when provided", () => {
    const prompt = botIntroPrompt({
      userName: "Ada",
      spaceName: null,
      disabledBuiltinTools: [],
      signupSurvey: {
        use: "work",
        teamSize: "2-10",
        reason: "Triage client emails every morning",
      },
    });
    expect(prompt).toContain("They signed up for work (team of 2-10).");
    expect(prompt).toContain('They said they signed up to: "Triage client emails every morning".');
    expect(prompt).toContain("Build directly on what they said they signed up for");
  });

  it("does not ask for a first name it does not have", () => {
    const withName = botIntroPrompt({ userName: "Ada", spaceName: null, disabledBuiltinTools: [] });
    const noName = botIntroPrompt({ userName: "", spaceName: null, disabledBuiltinTools: [] });
    expect(withName).toContain("greets them by first name");
    expect(noName).toContain("Its question greets them in a few words");
    expect(noName).not.toContain("first name");
  });

  it("escapes quotes in connected MCP server names", () => {
    expect(mcpConnectedPrompt('Docs "beta"')).toContain('"Docs \\"beta\\""');
  });

  it("asks a role's new bot for the company until shared memory has its profile", () => {
    const role = { title: "Web builder", summary: "Builds and updates the company's web pages" };
    const first = roleTemplateFirstPrompt({ userName: "Ada", role, hasCompanyProfile: false });
    expect(first).toContain(`${role.title}: ${role.summary}`);
    expect(first).toContain("company/profile.md");
    expect(
      roleTemplateFirstPrompt({ userName: "Ada", role, hasCompanyProfile: true }),
    ).not.toContain("company/profile.md");
  });

  it("names the person a role's new bot greets, and invites no placeholder without a name", () => {
    const role = { title: "Copywriter", summary: "Writes articles, site copy and guides" };
    for (const hasCompanyProfile of [false, true]) {
      const named = roleTemplateFirstPrompt({ userName: "Ada", role, hasCompanyProfile });
      expect(named).toContain("Ada added you.");
      expect(named).toContain("greets them by first name");
      const unnamed = roleTemplateFirstPrompt({ userName: "", role, hasCompanyProfile });
      expect(unnamed).not.toMatch(/first name|\[|\{|<name>/i);
    }
  });
});
