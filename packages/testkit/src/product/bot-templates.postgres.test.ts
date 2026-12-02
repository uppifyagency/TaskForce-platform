import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { AgentRuntime } from "@rakazo/adapter-kit";
import {
  ComposioConnector,
  FakeComposioClient,
  loadBotRole,
  ScriptedAgentRuntime,
} from "@rakazo/adapters";
import type { Bot, BotTemplateListing, MemoryDocument, MessageBlock } from "@rakazo/contracts";
import { BOT_TEMPLATE_CHANGED, isInlineTemplateSkill } from "@rakazo/contracts";
import { buildSkillMd, findBotTemplate } from "@rakazo/core";
import type { PrismaClient } from "@rakazo/db";
import { createDb } from "@rakazo/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { sessionCookieHeader } from "../index.js";
import { asSystem } from "../system-db.js";

type App = { request: (input: string, init?: RequestInit) => Response | Promise<Response> };
type Created = { bot: Bot; created: boolean };

const hasDb = process.env.VERIFY_DATABASE === "1" && Boolean(process.env.DATABASE_URL);
const describeIntegration = hasDb ? describe : describe.skip;

const briefing = findBotTemplate("morning-briefing")!;
const triage = findBotTemplate("inbox-triage")!;

const packageTemplate = {
  ...briefing,
  id: "test-guide",
  apps: [],
  skills: Array.from({ length: 7 }, (_, i) => ({
    name: `Guide-step-${i + 1}`,
    description: `Prepare example ${i + 1}.`,
    body: `Review example ${i + 1} before continuing.`,
  })),
  routines: [{ ...briefing.routines[0]!, prompt: "Review examples with @Guide-step-1." }],
  publicKnowledge: [
    { slug: "method", content: "Start with the example." },
    { slug: "terms", content: "A sample is one worked example." },
  ],
};

vi.mock(import("@rakazo/core"), async (importOriginal) => {
  const core = await importOriginal();
  return {
    ...core,
    findBotTemplate(id: string) {
      if (id === "test-triage") {
        return {
          ...triage,
          id,
          skills: [
            ...triage.skills,
            { name: "Inbox triage notes", description: "Notes", body: "Review notes." },
          ],
          routines: [
            { ...triage.routines[0]!, prompt: "Use @Inbox triage and @Inbox triage notes." },
          ],
        };
      }
      if (id === "test-guide") return packageTemplate;
      if (id === "test-invalid-guide") {
        return {
          ...packageTemplate,
          id,
          publicKnowledge: [{ slug: "../other", content: "Invalid" }],
        };
      }
      return core.findBotTemplate(id);
    },
  };
});

describeIntegration("bot templates", () => {
  let app: App;
  let db: PrismaClient;
  let stop: () => Promise<void>;
  const composio = new ComposioConnector({ client: new FakeComposioClient() });
  const stamp = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  let dataDir = "";
  const scripted = new ScriptedAgentRuntime();
  const instructions = new Map<string, string[]>();
  const runtime: AgentRuntime = {
    describe: () => scripted.describe(),
    abort: (runId) => scripted.abort(runId),
    run(request, context) {
      const botId = context?.botId ?? "";
      instructions.set(botId, [...(instructions.get(botId) ?? []), request.instructions]);
      return scripted.run(request, context);
    },
  };

  beforeAll(async () => {
    dataDir = mkdtempSync(path.join(tmpdir(), "rakazo-bot-templates-"));
    const { createApp } = await import("@rakazo/api/app");
    const handles = await createApp({
      databaseUrl: process.env.DATABASE_URL!,
      dataDir,
      sandboxProvider: "fake",
      agentRuntime: "scripted",
      wakeupDriver: "memory",
      composio,
      runtime,
    });
    app = handles.app;
    db = asSystem(handles.prisma);
    stop = handles.stop;
  });

  afterAll(async () => {
    try {
      await stop?.();
    } finally {
      if (dataDir) rmSync(dataDir, { recursive: true, force: true });
    }
  });

  it("creates the bot, its skill and a paused routine, and asks only for missing apps", async () => {
    const cookie = await signup(app, `template-${stamp}@rakazo.test`);
    const owner = await ownerOf(cookie);
    // Gmail is already connected, so only the calendar is asked for.
    await composio.begin(
      { provider: "gmail", redirectUrl: "http://127.0.0.1.invalid/callback" },
      {
        operationId: "template-test",
        traceId: "template-test",
        ...owner,
        signal: new AbortController().signal,
      },
    );

    const before = await rpc<BotTemplateListing[]>(app, cookie, "bots/templates");
    expect(before.find((item) => item.id === briefing.id)).toEqual({ ...briefing, botId: null });

    const { bot, created } = await rpc<Created>(app, cookie, "bots/createFromTemplate", {
      templateId: briefing.id,
      version: briefing.version,
    });
    expect(created).toBe(true);
    expect([bot.name, bot.description, bot.instructions]).toEqual([
      briefing.name,
      briefing.description,
      briefing.instructions,
    ]);

    const skills = await db.agentSkill.findMany({ where: owner });
    expect(skills.map((row) => [row.name, row.content, row.source])).toEqual([
      ["Morning briefing", buildSkillMd(briefing.skills.filter(isInlineTemplateSkill)[0]!), "user"],
    ]);
    const routines = await db.routine.findMany({ where: { botId: bot.id } });
    expect(routines.map((row) => [row.name, row.prompt, row.crons, row.active])).toEqual([
      ["Morning briefing", briefing.routines[0]!.prompt, ["30 7 * * 1-5"], false],
    ]);
    expect(routines[0]!.nextRunAt).toBeNull();
    // Nothing runs for the user: no intro, and no routine until they turn it on.
    expect(await db.run.count({ where: { botId: bot.id } })).toBe(0);

    const messages = await db.message.findMany({
      where: { threadId: bot.threadId! },
      orderBy: { createdAt: "asc" },
    });
    const blocks = messages.flatMap((message) => message.blocks as MessageBlock[]);
    expect(blocks.map((block) => block.kind)).toEqual(["app_connect", "import_setup"]);
    expect(blocks[0]).toMatchObject({ kind: "app_connect", name: "Google Calendar" });
    expect(blocks[1]).toEqual({
      kind: "import_setup",
      items: [{ kind: "routine", routineId: routines[0]!.id, name: "Morning briefing" }],
    });

    const after = await rpc<BotTemplateListing[]>(app, cookie, "bots/templates");
    expect(after.find((item) => item.id === briefing.id)?.botId).toBe(bot.id);
    expect(await db.agentImport.findMany({ where: owner, select: { source: true } })).toEqual([
      { source: "template" },
    ]);
  });

  it("knows which role a bot made from a role template works in", async () => {
    const cookie = await signup(app, `template-role-${stamp}@rakazo.test`);
    const made = async (template: { id: string; version: number }) =>
      (
        await rpc<Created>(app, cookie, "bots/createFromTemplate", {
          templateId: template.id,
          version: template.version,
        })
      ).bot;
    const social = await made(findBotTemplate("social-media")!);
    const morning = await made(briefing);
    expect((await loadBotRole(db, { ...social, spawnKey: null }))?.id).toBe("social-media");
    expect(await loadBotRole(db, { ...morning, spawnKey: null })).toBeUndefined();
  });

  it("tells a role template's bot on each run whether the apps its role needs are connected", async () => {
    const cookie = await signup(app, `template-apps-${stamp}@rakazo.test`);
    const emailer = findBotTemplate("email-marketer")!;
    const { bot } = await rpc<Created>(app, cookie, "bots/createFromTemplate", {
      templateId: emailer.id,
      version: emailer.version,
    });
    const runInstructions = async () => {
      const before = instructions.get(bot.id)?.length ?? 0;
      await rpc(app, cookie, "threads/send", {
        botId: bot.id,
        text: "Write the spring sale newsletter",
      });
      await vi.waitFor(
        async () => {
          const snap = await rpc<{ run?: { status: string } | null }>(app, cookie, "threads/get", {
            botId: bot.id,
          });
          expect(instructions.get(bot.id)?.length).toBe(before + 1);
          expect(!snap.run || ["completed", "failed", "cancelled"].includes(snap.run.status)).toBe(
            true,
          );
        },
        { timeout: 20_000, interval: 100 },
      );
      return instructions.get(bot.id)!.at(-1)!;
    };

    expect(await runInstructions()).toContain(
      "Apps your role works with: email not connected (gmail, outlook).",
    );
    await rpc(app, cookie, "connections/begin", {
      connectorId: "composio",
      provider: "GMAIL",
      displayName: "Shop",
    });
    expect(await runInstructions()).toContain(
      "Apps your role works with: email connected (gmail). Use a connected one for the work",
    );
  });

  it("returns the existing bot on a repeat, even from an older preview, until it is deleted", async () => {
    const cookie = await signup(app, `template-repeat-${stamp}@rakazo.test`);
    const owner = await ownerOf(cookie);
    const input = { templateId: triage.id, version: triage.version };

    const stale = await raw(app, cookie, "bots/createFromTemplate", { ...input, version: 999 });
    expect(stale.status).toBe(412);
    expect(JSON.stringify(await stale.json())).toContain(BOT_TEMPLATE_CHANGED);
    expect(await db.bot.count({ where: owner })).toBe(0);

    const results = await Promise.all([
      rpc<Created>(app, cookie, "bots/createFromTemplate", input),
      rpc<Created>(app, cookie, "bots/createFromTemplate", input),
    ]);
    expect(results[0]!.bot.id).toBe(results[1]!.bot.id);
    const again = await rpc<Created>(app, cookie, "bots/createFromTemplate", {
      ...input,
      version: 999,
    });
    expect([again.bot.id, again.created]).toEqual([results[0]!.bot.id, false]);
    expect(await db.bot.count({ where: owner })).toBe(1);
    expect(await db.routine.count({ where: owner })).toBe(1);

    // An archived bot no longer counts: the listing offers Create, which makes a new bot.
    await rpc(app, cookie, "bots/archive", { botId: again.bot.id });
    const listed = await rpc<BotTemplateListing[]>(app, cookie, "bots/templates");
    expect(listed.find((item) => item.id === triage.id)?.botId).toBeNull();
    // A refused create keeps the archived bot's record, so restoring it brings it back as Open.
    expect(
      (await raw(app, cookie, "bots/createFromTemplate", { ...input, version: 999 })).status,
    ).toBe(412);
    await rpc(app, cookie, "bots/restore", { botId: again.bot.id });
    const restored = await rpc<BotTemplateListing[]>(app, cookie, "bots/templates");
    expect(restored.find((item) => item.id === triage.id)?.botId).toBe(again.bot.id);
    await rpc(app, cookie, "bots/archive", { botId: again.bot.id });
    const replacement = await rpc<Created>(app, cookie, "bots/createFromTemplate", input);
    expect(replacement.created).toBe(true);
    expect(replacement.bot.id).not.toBe(again.bot.id);
    const repeated = await rpc<Created>(app, cookie, "bots/createFromTemplate", input);
    expect([repeated.bot.id, repeated.created]).toEqual([replacement.bot.id, false]);

    await rpc(app, cookie, "bots/remove", { botId: replacement.bot.id });
    const fresh = await rpc<Created>(app, cookie, "bots/createFromTemplate", input);
    expect(fresh.created).toBe(true);
    expect(fresh.bot.id).not.toBe(replacement.bot.id);
    // Each new copy reuses the unchanged skill the first one added instead of adding another.
    const skills = await db.agentSkill.findMany({ where: owner, select: { name: true } });
    expect(skills.map((row) => row.name)).toEqual(["Inbox triage"]);
    const routine = await db.routine.findFirstOrThrow({ where: { botId: fresh.bot.id } });
    expect(routine.prompt).toBe("Triage my new email with @Inbox triage.");
  });

  it("renames its skill on a clash and points the routine at the new name", async () => {
    const cookie = await signup(app, `template-clash-${stamp}@rakazo.test`);
    const existing = buildSkillMd({ name: "Inbox triage", description: "Mine", body: "Mine." });
    await rpc(app, cookie, "agentSkills/create", { content: existing });
    // The name the preview showed in the user's language is the one the bot gets.
    const { bot } = await rpc<Created>(app, cookie, "bots/createFromTemplate", {
      templateId: "test-triage",
      version: triage.version,
      name: "Posteingang sortieren",
    });
    expect(bot.name).toBe("Posteingang sortieren");
    const owner = await ownerOf(cookie);
    const skills = await db.agentSkill.findMany({ where: owner, orderBy: { name: "asc" } });
    expect(skills.map((row) => row.name).sort()).toEqual([
      "Inbox triage",
      "Inbox triage notes",
      "Inbox triage-2",
    ]);
    expect(skills.find((row) => row.name === "Inbox triage")!.content).toBe(existing);
    const routine = await db.routine.findFirstOrThrow({ where: { botId: bot.id } });
    expect(routine.prompt).toBe("Use @Inbox triage-2 and @Inbox triage notes.");

    // Made again after the first copy goes, it reuses the renamed, unchanged skill.
    await rpc(app, cookie, "bots/remove", { botId: bot.id });
    // Only the shorter name is reused on the next install.
    await db.agentSkill.deleteMany({ where: { ...owner, name: "Inbox triage notes" } });
    const again = await rpc<Created>(app, cookie, "bots/createFromTemplate", {
      templateId: "test-triage",
      version: triage.version,
    });
    const after = await db.agentSkill.findMany({ where: owner, orderBy: { name: "asc" } });
    expect(after.map((row) => row.name).sort()).toEqual([
      "Inbox triage",
      "Inbox triage notes",
      "Inbox triage-2",
    ]);
    const next = await db.routine.findFirstOrThrow({ where: { botId: again.bot.id } });
    expect(next.prompt).toBe("Use @Inbox triage-2 and @Inbox triage notes.");
  });

  it("installs all seven skills once and gives each copy its own starter knowledge", async () => {
    const cookie = await signup(app, `template-guide-${stamp}@rakazo.test`);
    const otherCookie = await signup(app, `template-other-guide-${stamp}@rakazo.test`);
    const input = { templateId: packageTemplate.id, version: packageTemplate.version };
    const install = (session: string) =>
      rpc<Created>(app, session, "bots/createFromTemplate", input);
    const [first, double] = await Promise.all([install(cookie), install(cookie)]);
    expect([first.created, double.created].sort()).toEqual([false, true]);
    expect(double.bot.id).toBe(first.bot.id);
    expect(await install(cookie)).toMatchObject({ created: false, bot: { id: first.bot.id } });
    const second = await install(otherCookie);
    expect(second.created).toBe(true);
    const read = (session: string, botId: string) =>
      rpc<MemoryDocument[]>(app, session, "memory/list", { botId });
    const contents = packageTemplate.publicKnowledge.map((entry) => entry.content);
    for (const [session, bot] of [
      [cookie, first.bot],
      [otherCookie, second.bot],
    ] as const) {
      const owner = await ownerOf(session);
      const skills = await db.agentSkill.findMany({ where: owner, orderBy: { name: "asc" } });
      expect(skills.map((skill) => skill.content)).toEqual(
        packageTemplate.skills.map(buildSkillMd),
      );
      const knowledge = (await read(session, bot.id)).filter((doc) =>
        contents.includes(doc.content),
      );
      expect(knowledge.map((doc) => doc.content).sort()).toEqual([...contents].sort());
      expect(knowledge.every((doc) => doc.botId === bot.id && doc.scope === "bot")).toBe(true);
      const shared = await rpc<MemoryDocument[]>(app, session, "memory/list", { scope: "user" });
      expect(shared.some((doc) => contents.includes(doc.content))).toBe(false);
    }

    const otherBot = await rpc<Created>(app, cookie, "bots/createFromTemplate", {
      templateId: briefing.id,
      version: briefing.version,
    });
    expect(
      (await read(cookie, otherBot.bot.id)).some((doc) => contents.includes(doc.content)),
    ).toBe(false);
    expect(await read(otherCookie, first.bot.id)).toEqual([]);
    const original = (await read(cookie, first.bot.id)).find((doc) => doc.content === contents[0])!;
    await rpc(app, cookie, "memory/update", {
      documentId: original.id,
      content: "Changed in this copy.",
    });
    expect((await read(otherCookie, second.bot.id)).map((doc) => doc.content)).toContain(
      contents[0],
    );
  });

  it("writes nothing when the last write fails", async () => {
    const cookie = await signup(app, `template-rollback-${stamp}@rakazo.test`);
    const owner = await ownerOf(cookie);
    const count = async () => ({
      bots: await db.bot.count({ where: owner }),
      routines: await db.routine.count({ where: owner }),
      skills: await db.agentSkill.count({ where: owner }),
      imports: await db.agentImport.count({ where: owner }),
      documents: await db.memoryDocument.count({ where: owner }),
      revisions: await db.memoryRevision.count({ where: { document: owner } }),
    });
    const before = await count();
    const invalid = await raw(app, cookie, "bots/createFromTemplate", {
      templateId: "test-invalid-guide",
      version: packageTemplate.version,
    });
    expect(invalid.status).toBeGreaterThanOrEqual(400);
    expect(await count()).toEqual(before);
    const ownerDb = createDb(process.env.DATABASE_MIGRATION_URL ?? process.env.DATABASE_URL!);
    await ownerDb.prisma.$executeRawUnsafe(`
      CREATE OR REPLACE FUNCTION bot_template_test_fail() RETURNS trigger AS $$
      BEGIN RAISE EXCEPTION 'injected failure'; END $$ LANGUAGE plpgsql`);
    await ownerDb.prisma.$executeRawUnsafe(
      `CREATE TRIGGER bot_template_test_fail BEFORE INSERT ON agent_imports
       FOR EACH ROW EXECUTE FUNCTION bot_template_test_fail()`,
    );
    try {
      const response = await raw(app, cookie, "bots/createFromTemplate", {
        templateId: packageTemplate.id,
        version: packageTemplate.version,
      });
      expect(response.status).toBeGreaterThanOrEqual(400);
    } finally {
      await ownerDb.prisma.$executeRawUnsafe(
        "DROP TRIGGER IF EXISTS bot_template_test_fail ON agent_imports",
      );
      await ownerDb.prisma.$disconnect();
    }
    expect(await count()).toEqual(before);
  });

  async function ownerOf(cookie: string) {
    const me = await rpc<{ userId: string; spaceId: string }>(app, cookie, "me");
    return { spaceId: me.spaceId, userId: me.userId };
  }
});

async function signup(app: App, email: string) {
  const response = await app.request("/api/auth/sign-up/email", {
    method: "POST",
    headers: { "content-type": "application/json", origin: "http://127.0.0.1:5173" },
    body: JSON.stringify({ email, password: "test-password-123", name: "Template User" }),
  });
  expect(response.status).toBeLessThan(400);
  return sessionCookieHeader(response);
}

async function rpc<T>(app: App, cookie: string, proc: string, body: unknown = {}): Promise<T> {
  const res = await raw(app, cookie, proc, body);
  const text = await res.text();
  const parsed = JSON.parse(text) as { json?: T; error?: { message?: string } };
  if (res.status >= 400 || parsed.error) {
    throw new Error(`${proc} ${res.status}: ${parsed.error?.message ?? text}`);
  }
  return parsed.json as T;
}

async function raw(app: App, cookie: string, proc: string, body: unknown) {
  return app.request(`/rpc/${proc}`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie, origin: "http://127.0.0.1:5173" },
    body: JSON.stringify({ json: body }),
  });
}
