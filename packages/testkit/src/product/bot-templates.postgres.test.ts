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
import type {
  Bot,
  BotTemplateListing,
  BotTemplateShare,
  BotTemplateSharing,
  MemoryDocument,
  MessageBlock,
} from "@rakazo/contracts";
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

// Reviews shared bots; stubbed in beforeAll before the app reads its environment.
const adminEmail = `template-admin-${Date.now()}@rakazo.test`;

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
    vi.stubEnv("RAKAZO_ADMIN_EMAILS", adminEmail);
    try {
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
    } finally {
      vi.unstubAllEnvs();
    }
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
    expect(before.find((item) => item.id === briefing.id)).toEqual({
      ...briefing,
      botId: null,
      community: false,
    });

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

  it("ignores disabled plugin skills when sharing a bot and copying a template", async () => {
    const cookie = await signup(app, `template-plugin-${stamp}@rakazo.test`);
    const owner = await ownerOf(cookie);
    const plugin = triage.skills.find(isInlineTemplateSkill)!;
    await db.agentSkill.create({
      data: {
        ...owner,
        source: "plugin",
        name: plugin.name,
        description: plugin.description,
        content: buildSkillMd(plugin),
      },
    });
    await rpc(app, cookie, "agentSkills/create", {
      content: buildSkillMd({ name: "Inbox", description: "Read mail", body: "Read new mail." }),
    });
    const bot = await db.bot.create({
      data: { ...owner, name: "Mail bot", color: "gray", instructions: "Use @Inbox triage." },
    });
    const before = await fingerprintOf(cookie, bot.id);
    await db.space.update({
      where: { id: owner.spaceId },
      data: { organization: { update: { allowPersonalPlugins: false } } },
    });
    // The shorter personal skill now resolves, so sharing must include it.
    const fingerprint = await fingerprintOf(cookie, bot.id);
    expect(fingerprint).not.toBe(before);
    const share = await rpc<BotTemplateShare>(app, cookie, "bots/shareTemplate", {
      botId: bot.id,
      fingerprint,
      summary: "Review mail",
    });
    const saved = await db.botTemplateShare.findUniqueOrThrow({ where: { id: share.id } });
    expect(saved.template).toMatchObject({ skills: [{ name: "Inbox" }] });

    // The identical plugin document cannot substitute for the template's own skill.
    const copy = await rpc<Created>(app, cookie, "bots/createFromTemplate", {
      templateId: triage.id,
      version: triage.version,
    });
    const routine = await db.routine.findFirstOrThrow({ where: { botId: copy.bot.id } });
    expect(routine.prompt).toContain("@Inbox triage-2");
    expect(
      await db.agentSkill.findFirst({ where: { ...owner, name: "Inbox triage-2" } }),
    ).toMatchObject({ source: "user" });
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

  it("lists a bot its maker shares once an admin approves it, as a versioned template", async () => {
    const cookie = await signup(app, `template-share-${stamp}@rakazo.test`);
    const owner = await ownerOf(cookie);
    const digest = buildSkillMd({
      name: "Weekly digest",
      description: "How to write the digest",
      body: "Lead with decisions.",
    });
    await rpc(app, cookie, "agentSkills/create", { content: digest });
    // Not mentioned by the bot, so it stays out of the template.
    await rpc(app, cookie, "agentSkills/create", {
      content: buildSkillMd({ name: "Private notes", description: "Mine", body: "Mine." }),
    });
    const bot = await db.bot.create({
      data: { ...owner, name: "Digest bot", color: "gray", instructions: "Write calm digests." },
    });
    await db.routine.createMany({
      data: [
        {
          ...owner,
          botId: bot.id,
          name: "Friday digest",
          prompt: "Send the week's digest with @Weekly digest.",
          crons: ["0 16 * * 5"],
        },
        // A recurring schedule must not make a routine tied to the owner's events shareable.
        {
          ...owner,
          botId: bot.id,
          name: "On push",
          prompt: "Summarize it.",
          crons: ["0 9 * * *"],
          subscriptions: [{ kind: "webhook" }],
        },
      ],
    });

    const sharing = await rpc<BotTemplateSharing>(app, cookie, "bots/templateSharing", {
      botId: bot.id,
    });
    expect(sharing).toEqual({
      fingerprint: expect.any(String),
      latest: null,
      listed: false,
    });

    const share = {
      botId: bot.id,
      fingerprint: sharing.fingerprint,
      summary: "A calm Friday digest.",
    };
    // Nothing personal goes into a listing.
    const leaky = await raw(app, cookie, "bots/shareTemplate", {
      ...share,
      summary: "Mail me at owner@rakazo.test",
    });
    expect(leaky.status).toBe(422);

    const pending = await rpc<BotTemplateShare>(app, cookie, "bots/shareTemplate", share);
    expect(pending.status).toBe("pending");
    const viewer = await signup(app, `template-viewer-${stamp}@rakazo.test`);
    const listed = async () =>
      (await rpc<BotTemplateListing[]>(app, viewer, "bots/templates")).filter(
        (item) => item.community,
      );
    expect(await listed()).toEqual([]);
    // Someone else can neither share the bot nor review it.
    expect((await raw(app, viewer, "bots/shareTemplate", share)).status).toBe(404);
    expect((await raw(app, viewer, "bots/templateShares", {})).status).toBe(403);

    const admin = await signup(app, adminEmail);
    await db.user.update({ where: { email: adminEmail }, data: { emailVerified: true } });
    const queue = await rpc<BotTemplateShare[]>(app, admin, "bots/templateShares", {});
    expect(queue.map((item) => item.id)).toContain(pending.id);
    await rpc(app, admin, "bots/reviewTemplateShare", { id: pending.id, decision: "approve" });

    const [first] = await listed();
    expect(first).toEqual({
      id: expect.any(String),
      version: 1,
      name: "Digest bot",
      summary: "A calm Friday digest.",
      description: "",
      instructions: "Write calm digests.",
      skills: [
        {
          name: "Weekly digest",
          description: "How to write the digest",
          body: "Lead with decisions.",
        },
      ],
      routines: [
        {
          name: "Friday digest",
          prompt: "Send the week's digest with @Weekly digest.",
          crons: ["0 16 * * 5"],
        },
      ],
      apps: [],
      community: true,
      botId: null,
    });
    const { bot: copy } = await rpc<Created>(app, viewer, "bots/createFromTemplate", {
      templateId: first!.id,
      version: 1,
    });
    const copyOwner = await ownerOf(viewer);
    expect(copy.instructions).toBe("Write calm digests.");
    const copied = await db.agentSkill.findMany({ where: copyOwner, select: { name: true } });
    expect(copied).toEqual([{ name: "Weekly digest" }]);
    const routines = await db.routine.findMany({ where: { botId: copy.id } });
    expect(routines.map((row) => [row.name, row.active])).toEqual([["Friday digest", false]]);

    // A new version replaces the listed one only once it is approved.
    await db.bot.update({ where: { id: bot.id }, data: { instructions: "Write short digests." } });
    // A request sent from what the owner saw before the change is refused.
    expect((await raw(app, cookie, "bots/shareTemplate", share)).status).toBe(409);
    const next = await rpc<BotTemplateShare>(app, cookie, "bots/shareTemplate", {
      ...share,
      fingerprint: await fingerprintOf(cookie, bot.id),
    });
    expect((await listed()).map((item) => item.version)).toEqual([1]);
    await rpc(app, admin, "bots/reviewTemplateShare", { id: next.id, decision: "approve" });
    const [second] = await listed();
    expect([second!.id, second!.version, second!.instructions]).toEqual([
      first!.id,
      2,
      "Write short digests.",
    ]);
    expect(second!.botId).toBe(copy.id);

    await rpc(app, cookie, "bots/unshareTemplate", { botId: bot.id });
    expect(await listed()).toEqual([]);
  });

  it("refuses to share a bot without instructions as the sender's mistake", async () => {
    const cookie = await signup(app, `template-empty-${stamp}@rakazo.test`);
    const bot = await db.bot.create({
      data: { ...(await ownerOf(cookie)), name: "Blank bot", color: "gray" },
    });
    const sharing = await rpc<BotTemplateSharing>(app, cookie, "bots/templateSharing", {
      botId: bot.id,
    });
    const sent = await raw(app, cookie, "bots/shareTemplate", {
      botId: bot.id,
      fingerprint: sharing.fingerprint,
      summary: "Nothing yet.",
    });
    expect(sent.status).toBe(422);
    expect(await db.botTemplateShare.count({ where: { botId: bot.id } })).toBe(0);
  });

  it("keeps one request per bot and one decision per request when sent at once", async () => {
    const cookie = await signup(app, `template-race-${stamp}@rakazo.test`);
    const bot = await db.bot.create({
      data: { ...(await ownerOf(cookie)), name: "Race bot", color: "gray", instructions: "Hi." },
    });
    const share = {
      botId: bot.id,
      fingerprint: await fingerprintOf(cookie, bot.id),
      summary: "Says hi.",
    };
    const sent = await Promise.all(
      Array.from({ length: 8 }, () => raw(app, cookie, "bots/shareTemplate", share)),
    );
    expect(sent.every((res) => res.status === 200)).toBe(true);
    const pending = await db.botTemplateShare.findMany({
      where: { botId: bot.id, status: "pending" },
    });
    expect(pending).toHaveLength(1);

    const admin = await adminCookie();
    const reviews = await Promise.all(
      [0, 1].map(() =>
        raw(app, admin, "bots/reviewTemplateShare", { id: pending[0]!.id, decision: "approve" }),
      ),
    );
    expect(reviews.map((res) => res.status).sort()).toEqual([200, 409]);
    expect(await db.botTemplateShare.count({ where: { botId: bot.id } })).toBe(1);
  });

  it("lists a bot shared again after it stopped under a new id, not an old version", async () => {
    const cookie = await signup(app, `template-again-${stamp}@rakazo.test`);
    const bot = await db.bot.create({
      data: { ...(await ownerOf(cookie)), name: "Again bot", color: "gray", instructions: "One." },
    });
    const share = { botId: bot.id, summary: "Again." };
    const admin = await adminCookie();
    const approve = async () => {
      const sent = await rpc<BotTemplateShare>(app, cookie, "bots/shareTemplate", {
        ...share,
        fingerprint: await fingerprintOf(cookie, bot.id),
      });
      await rpc(app, admin, "bots/reviewTemplateShare", { id: sent.id, decision: "approve" });
      const rows = await db.botTemplateShare.findMany({ where: { botId: bot.id } });
      return rows[0]!;
    };
    const first = await approve();
    await rpc(app, cookie, "bots/unshareTemplate", { botId: bot.id });
    await db.bot.update({ where: { id: bot.id }, data: { instructions: "Two." } });
    const second = await approve();
    expect(second.templateId).not.toBe(first.templateId);
    // A preview of the version taken down cannot create the new content.
    const viewer = await signup(app, `template-again-viewer-${stamp}@rakazo.test`);
    const stale = await raw(app, viewer, "bots/createFromTemplate", {
      templateId: first.templateId,
      version: first.version,
    });
    expect(stale.status).toBe(404);
  });

  it("takes an archived bot's listing down until the bot is restored", async () => {
    const cookie = await signup(app, `template-archive-${stamp}@rakazo.test`);
    const bot = await db.bot.create({
      data: { ...(await ownerOf(cookie)), name: "Archive bot", color: "gray", instructions: "Hi." },
    });
    const admin = await adminCookie();
    const sent = await rpc<BotTemplateShare>(app, cookie, "bots/shareTemplate", {
      botId: bot.id,
      fingerprint: await fingerprintOf(cookie, bot.id),
      summary: "Says hi.",
    });
    await rpc(app, admin, "bots/reviewTemplateShare", { id: sent.id, decision: "approve" });
    const { templateId } = await db.botTemplateShare.findFirstOrThrow({ where: { id: sent.id } });
    const viewer = await signup(app, `template-archive-viewer-${stamp}@rakazo.test`);
    const listed = async () =>
      (await rpc<BotTemplateListing[]>(app, viewer, "bots/templates")).some(
        (item) => item.id === templateId,
      );
    expect(await listed()).toBe(true);

    await rpc(app, cookie, "bots/archive", { botId: bot.id });
    expect(await listed()).toBe(false);
    const create = await raw(app, viewer, "bots/createFromTemplate", { templateId, version: 1 });
    expect(create.status).toBe(404);

    await rpc(app, cookie, "bots/restore", { botId: bot.id });
    expect(await listed()).toBe(true);
  });

  it("stops sharing a bot whose new request is being sent at the same moment", async () => {
    const cookie = await signup(app, `template-stop-race-${stamp}@rakazo.test`);
    const bot = await db.bot.create({
      data: { ...(await ownerOf(cookie)), name: "Stop bot", color: "gray", instructions: "Hi." },
    });
    const share = {
      botId: bot.id,
      fingerprint: await fingerprintOf(cookie, bot.id),
      summary: "Says hi.",
    };
    const admin = await adminCookie();
    const sent = await rpc<BotTemplateShare>(app, cookie, "bots/shareTemplate", share);
    await rpc(app, admin, "bots/reviewTemplateShare", { id: sent.id, decision: "approve" });
    const { templateId } = await db.botTemplateShare.findFirstOrThrow({ where: { id: sent.id } });
    // A send holding the bot, about to add its request under the listed id, as shareTemplate does.
    let stopped: Promise<unknown> = Promise.resolve();
    await db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT id FROM bots WHERE id = ${bot.id} FOR UPDATE`;
      let done = false;
      stopped = rpc(app, cookie, "bots/unshareTemplate", { botId: bot.id }).finally(() => {
        done = true;
      });
      await vi.waitFor(
        async () => {
          if (done) return;
          const [waiting] = await db.$queryRaw<Array<{ count: bigint }>>`
            SELECT count(*) AS count FROM pg_locks WHERE NOT granted`;
          if (!(Number(waiting?.count) > 0)) throw new Error("Stop sharing never waited");
        },
        { interval: 50, timeout: 5_000 },
      );
      await tx.botTemplateShare.create({
        data: { templateId, botId: bot.id, userId: bot.userId, template: sent.template },
      });
    });
    await stopped;
    // Otherwise the request survives under the old id and an approval lists it as version 1.
    expect(await db.botTemplateShare.count({ where: { botId: bot.id } })).toBe(0);
  });

  /** What the owner's share form reads, and sends back with the request. */
  async function fingerprintOf(cookie: string, botId: string) {
    const sharing = await rpc<BotTemplateSharing>(app, cookie, "bots/templateSharing", { botId });
    return sharing.fingerprint;
  }

  /** The admin signs up in the first sharing test, or here when run alone. */
  async function adminCookie() {
    if (!(await db.user.findUnique({ where: { email: adminEmail } }))) {
      await signup(app, adminEmail);
    }
    await db.user.update({ where: { email: adminEmail }, data: { emailVerified: true } });
    const response = await app.request("/api/auth/sign-in/email", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://127.0.0.1:5173" },
      body: JSON.stringify({ email: adminEmail, password: "test-password-123" }),
    });
    expect(response.status).toBeLessThan(400);
    return sessionCookieHeader(response);
  }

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
