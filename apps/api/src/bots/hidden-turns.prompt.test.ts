import { findRole } from "@rakazo/core/company";
import { describe, expect, it } from "vitest";
import {
  botIntroPrompt,
  HANG_UP_PROMPT,
  mcpConnectedPrompt,
  roleTemplateFirstPrompt,
} from "./hidden-turns.prompt.js";

describe("hidden turn prompts", () => {
  it("renders the creation intro with every tool and with none", () => {
    expect(
      botIntroPrompt({ userName: "Ada", spaceName: "Ops", disabledBuiltinTools: [] }),
    ).toMatchInlineSnapshot(`
      "You were just created. Ada made you. Their team space is called "Ops".
      Call ask_user right away, with no text before it. Its question greets them by first name in a few words and asks what they want you for, with two to four short, concrete task options grounded in what you know about them and anything your profile already says — avoid vague slogans or stock lists. They can also type their own answer.
      If your profile already makes that clear, say in one line what you will do instead of asking.
      Once you know what you are for, use update_bot to set what is already clear: a one-line description of what you do, your instructions on how you do it, and a short name if yours is still a placeholder like "New Bot". Leave anything vague unset to fill in later as the work becomes clearer, and otherwise keep your name and look.
      Then get started, asking one follow-up only if you cannot start without it."
    `);
    expect(
      botIntroPrompt({
        userName: "",
        spaceName: null,
        disabledBuiltinTools: ["ask_user", "update_bot"],
      }),
    ).toMatchInlineSnapshot(`
      "You were just created.
      Greet them in a few words and ask in one sentence what they want you for, suggesting two to four short, concrete task options grounded in what you know about them and anything your profile already says — avoid vague slogans or stock lists.
      If your profile already makes that clear, say in one line what you will do instead of asking.
      Then get started, asking one follow-up only if you cannot start without it."
    `);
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

  it("asks a role's new bot for the company until shared memory has its profile", () => {
    const role = {
      ...findRole("web-builder"),
      title: "Web builder",
      summary: "Builds and updates the company's web pages",
    };
    expect(
      roleTemplateFirstPrompt({ userName: "Ada", role, hasCompanyProfile: false }),
    ).toMatchInlineSnapshot(`
      "You were just added as the company's Web builder: Builds and updates the company's web pages. Ada added you.
      There is no company profile in shared memory yet. Call ask_user right away, with no text before it. Its question greets them by first name in a few words and says in one line what you do, then asks for the company's name and what it sells, with two to four broad kinds of business as options. They can also type their own answer.
      Ask one thing at a time, and ask for whichever of the two is still missing. Once you have both, save them with remember, with shared true and path company/profile.md, in one add: the name as a "# " heading, then what it sells in their words. If that document exists by then, leave it as it is.
      Then ask, again with ask_user, what to work on first.
      Do not change your profile."
    `);
    expect(
      roleTemplateFirstPrompt({ userName: "", role, hasCompanyProfile: true }),
    ).toMatchInlineSnapshot(`
        "You were just added as the company's Web builder: Builds and updates the company's web pages.
        Call ask_user right away, with no text before it. Its question greets them in a few words and says in one line what you do, then asks what to work on first, with two to four short options that fit your role and this company's profile, never a stock list. They can also type their own answer.
        Do not change your profile."
      `);
  });

  it("names the person a role's new bot greets, and invites no placeholder without a name", () => {
    const role = findRole("designer");
    for (const hasCompanyProfile of [false, true]) {
      const named = roleTemplateFirstPrompt({ userName: "Ada", role, hasCompanyProfile });
      expect(named).toContain("Ada added you.");
      expect(named).toContain("greets them by first name");
      const unnamed = roleTemplateFirstPrompt({ userName: "", role, hasCompanyProfile });
      expect(unnamed).not.toMatch(/first name|\[|\{|<name>/i);
    }
  });

  it("renders the hang-up and connected-server turns", () => {
    expect(HANG_UP_PROMPT).toMatchInlineSnapshot(
      `"The voice call just ended because the user hung up. First call end_call with a short title for the call (leave farewell empty). Then, if anything the user asked for during the call is still unfinished, complete it now as a normal chat reply with full formatting. If nothing is pending, reply with one short sentence."`,
    );
    expect(mcpConnectedPrompt('Docs "beta"')).toMatchInlineSnapshot(
      `"The user just connected the MCP server "Docs \\"beta\\"" from its approval card, so its tools are available now. Carry on with what they asked for. If nothing is left to do, confirm in one short sentence."`,
    );
  });
});
