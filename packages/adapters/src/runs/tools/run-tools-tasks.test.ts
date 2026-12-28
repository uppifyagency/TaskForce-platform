import type { PortableFile } from "@rakazo/adapter-kit";
import { describe, expect, it, vi } from "vitest";
import type { RunContext } from "../assembly/run-context.js";
import type { ToolCall } from "./run-tool-gate.js";
import { taskTools } from "./run-tools-tasks.js";

type Row = {
  id: string;
  name: string;
  threadId: string | null;
  spaceId: string;
  botId: string;
  userId?: string;
};

/**
 * The bot's routines in its own chat, the group and none (made on the web), plus another member's
 * in the group, filtered like the database would.
 */
function groupRun() {
  const rows: Row[] = [
    { id: "routine-dm", name: "Daily check", threadId: "dm-thread", spaceId: "s", botId: "b" },
    { id: "routine-group", name: "Digest", threadId: "group-thread", spaceId: "s", botId: "b" },
    { id: "routine-web", name: "Weekly", threadId: null, spaceId: "s", botId: "b" },
    {
      id: "routine-peer",
      name: "Peer",
      threadId: "group-thread",
      spaceId: "s",
      botId: "other",
      userId: "u",
    },
    {
      id: "routine-colleague",
      name: "Colleague's",
      threadId: "other-thread",
      spaceId: "s",
      botId: "other",
      userId: "colleague",
    },
  ];
  const matches = (where: Record<string, unknown>) =>
    rows.filter((row) =>
      (["id", "name", "threadId", "spaceId", "botId"] as const).every(
        (key) => where[key] === undefined || where[key] === row[key],
      ),
    );
  const saved = (row: Row) => ({
    ...row,
    prompt: "p",
    crons: ["0 9 * * *"],
    timezone: "UTC",
    active: true,
    inChat: false,
    nextRunAt: new Date("2100-01-01T09:00:00Z"),
    watch: null,
    webhookEnabled: false,
    githubEnabled: false,
    messageProvider: null,
    emailSenders: null,
    subscriptions: [],
  });
  const findMany = vi.fn(async ({ where }: { where: Record<string, unknown> }) =>
    matches(where).map(saved),
  );
  const findFirst = vi.fn(async ({ where }: { where: Record<string, unknown> }) => {
    const row = matches(where)[0];
    return row ? saved(row) : null;
  });
  const count = vi.fn(
    async ({ where }: { where: Record<string, unknown> }) => matches(where).length,
  );
  const deleteMany = vi.fn(async () => ({ count: 1 }));
  const updateMany = vi.fn(async () => ({ count: 1 }));
  const bots = [
    { id: "other", name: "Other", thread: { id: "other-thread" } },
    { id: "b", name: "Bot", thread: { id: "dm-thread" } },
  ];
  const findBots = vi.fn(
    async ({ where }: { where: { spaceId: string; id?: string; name?: string } }) =>
      bots.filter(
        (row) =>
          where.spaceId === "s" &&
          (where.id === undefined || where.id === row.id) &&
          (where.name === undefined || where.name === row.name),
      ),
  );
  const ctx = {
    deps: {
      prisma: {
        routine: { count, findMany, findFirst, deleteMany, updateMany },
        bot: {
          findMany: findBots,
          findFirst: vi.fn(
            async (args: { where: { spaceId: string; id?: string } }) =>
              (await findBots(args))[0] ?? null,
          ),
        },
        scratchpadItem: { findMany: vi.fn(async () => []) },
        taughtSkill: { findMany: vi.fn(async () => []) },
        space: { findFirst: vi.fn(async () => null) },
        agentSkill: { findMany: vi.fn(async () => []) },
      },
      jobs: { cancel: vi.fn(async () => undefined) },
      events: { append: vi.fn(async () => undefined) },
    },
    fleetRun: { spaceId: "s", userId: "u", botId: "b" },
    run: { id: "run-1", spaceId: "s", userId: "u", threadId: "group-thread" },
    bot: { id: "b", name: "Bot" },
    thread: { id: "group-thread", groupId: "group-1" },
    tools: { offered: [] },
  } as unknown as RunContext;
  const call = (name: string, args: Record<string, unknown> = {}) =>
    ({ name, args, finish: async (result: unknown) => result }) as unknown as ToolCall;
  return { ctx, call, deleteMany, updateMany };
}

describe("routine tools in a group run", () => {
  it("discovers MCP event sources and arguments under the chat caller's access", async () => {
    const { ctx, call } = groupRun();
    const sources = [{ id: "build-app", name: "Build app" }];
    const events = [
      {
        name: "build.failed",
        argumentNames: ["project"],
        requiredArguments: ["project"],
        acceptsArguments: true,
      },
    ];
    const servers = vi.fn(async () => sources);
    const types = vi.fn(async () => events);
    const inputSchema = { properties: { project: { type: "string" } }, required: ["project"] };
    const schema = vi.fn(async () => inputSchema);
    ctx.deps.mcpEvents = {
      servers,
      types,
      schema,
      validate: async () => undefined,
      poll: async () => {
        throw new Error("Discovery does not poll.");
      },
      stillAuthorized: async () => true,
    };
    const scope = { spaceId: "s", botId: "b", userId: "u" };
    await expect(taskTools.schedule_events!(ctx, call("schedule_events"))).resolves.toEqual({
      sources,
    });
    await expect(
      taskTools.schedule_events!(ctx, call("schedule_events", { serverId: "build-app" })),
    ).resolves.toEqual({ events });
    await expect(
      taskTools.schedule_events!(
        ctx,
        call("schedule_events", { serverId: "build-app", event: "build.failed" }),
      ),
    ).resolves.toEqual({ inputSchema });
    expect(servers).toHaveBeenCalledWith(scope);
    expect(types).toHaveBeenCalledWith(scope, "build-app");
    expect(schema).toHaveBeenCalledWith(scope, "build-app", "build.failed");
  });

  it("lists the bot's routines from every chat and marks the group's own", async () => {
    const { ctx, call } = groupRun();
    const marks = [
      ["routine-dm", false],
      ["routine-group", true],
      ["routine-web", false],
    ];
    const note =
      "inThisChat marks the routines this group chat can change; change the others from the bot's own chat.";
    const listed = (await taskTools.schedule_list!(ctx, call("schedule_list"))) as {
      note: string;
      routines: { routineId: string; inThisChat: boolean }[];
    };
    expect(listed.routines.map((row) => [row.routineId, row.inThisChat])).toEqual(marks);
    expect(listed.note).toBe(note);
    const catalog = (await taskTools.task_catalog!(ctx, call("task_catalog"))) as {
      routinesNote: string;
      routines: typeof listed.routines;
    };
    expect(catalog.routines.map((row) => [row.routineId, row.inThisChat])).toEqual(marks);
    expect(catalog.routinesNote).toBe(note);
  });

  it("reads one of the bot's routines by id, and not another bot's", async () => {
    const { ctx, call } = groupRun();
    const read = (routineId: string) =>
      taskTools.schedule_list!(ctx, call("schedule_list", { routineId, offset: null }));
    const one = (await read("routine-web")) as { routines: { routineId: string }[] };
    expect(one.routines.map((row) => row.routineId)).toEqual(["routine-web"]);
    await expect(read("routine-peer")).resolves.toEqual({ error: "Schedule not found." });
  });

  it("refuses to change a listed routine from another chat, saying where it is", async () => {
    const { ctx, call, deleteMany } = groupRun();
    const error = {
      error: "That routine is not this group chat's. Change it from the bot's own chat.",
    };
    await expect(
      taskTools.schedule_update!(
        ctx,
        call("schedule_update", { routineId: "routine-dm", name: "x" }),
      ),
    ).resolves.toEqual(error);
    await expect(
      taskTools.schedule_cancel!(ctx, call("schedule_cancel", { name: "Daily check" })),
    ).resolves.toEqual(error);
    await expect(
      taskTools.schedule_cancel!(ctx, call("schedule_cancel", { routineId: "routine-web" })),
    ).resolves.toEqual(error);
    for (const routineId of ["made-up", "routine-peer"]) {
      await expect(
        taskTools.schedule_cancel!(ctx, call("schedule_cancel", { routineId })),
      ).resolves.toEqual({ error: "Schedule not found." });
      await expect(
        taskTools.schedule_update!(ctx, call("schedule_update", { routineId, name: "x" })),
      ).resolves.toEqual({ error: "Schedule not found." });
    }
    expect(deleteMany).not.toHaveBeenCalled();
  });
});

function skillRow(id: string, name: string, files: Record<string, string>) {
  return {
    id,
    spaceId: "s",
    userId: "u",
    name,
    description: "Says hello",
    content: `---\nname: ${name}\ndescription: Says hello\n---\nRun scripts/hello.sh.`,
    source: "user",
    files,
  };
}

function skillRun(options: {
  kind: string;
  files: Record<string, string>;
  shell?: boolean;
  more?: Array<ReturnType<typeof skillRow>>;
}) {
  const rows = [skillRow("skill-1", "Hello world", options.files), ...(options.more ?? [])];
  const disk = new Map<string, string>();
  const writeFile = vi.fn(async (_computer: unknown, file: PortableFile) => {
    disk.set(file.path, new TextDecoder().decode(file.content));
  });
  const readFile = vi.fn(async (_computer: unknown, path: string) => {
    const text = disk.get(path);
    if (text === undefined) throw new Error("no such file");
    return new TextEncoder().encode(text);
  });
  const getComputer = vi.fn(async () => ({
    id: "c",
    botId: "b",
    kind: options.kind,
    providerRef: "c",
  }));
  const ctx = {
    deps: {
      prisma: {
        space: { findFirst: vi.fn(async () => null) },
        agentSkill: {
          findMany: vi.fn(async () => rows),
          findFirst: vi.fn(
            async ({ where }: { where: { id: string } }) =>
              rows.find((row) => row.id === where.id) ?? null,
          ),
        },
      },
      sandbox: { writeFile, readFile },
    },
    run: { id: "run-1", spaceId: "s", userId: "u", threadId: "t" },
    bot: { id: "b", name: "Bot" },
    thread: { id: "t", groupId: null },
    tools: { offered: [], builtins: options.shell === false ? [] : [{ name: "shell" }] },
    computer: {
      available: true,
      kind: options.kind,
      stored: { kind: options.kind },
      mode: "personal",
      get: getComputer,
      checkpoint: { markDirty: vi.fn() },
    },
    context: { signal: new AbortController().signal },
  } as unknown as RunContext;
  const read = (args: Record<string, unknown>) =>
    taskTools.skill_read!(ctx, {
      name: "skill_read",
      args,
      finish: async (result: unknown) => result,
    } as unknown as ToolCall);
  return { read, writeFile, getComputer, disk };
}

describe("skill_read on a bot's computer", () => {
  const files = { "scripts/hello.sh": "#!/bin/sh\necho hello", "README.md": "Read me" };

  it("copies the skill to its folder, answers the folder, and copies it once", async () => {
    const { read, writeFile, disk } = skillRun({ kind: "fake", files });
    const first = await read({ name: "Hello world" });
    expect(first).toMatchObject({
      folder: expect.stringMatching(/^\.\/\.skills\/hello-world-[0-9a-f]{8}$/),
      files: ["README.md", "scripts/hello.sh"],
    });
    const { folder } = first as { folder: string };
    expect(disk.get(`${folder.slice(2)}/scripts/hello.sh`)).toBe(files["scripts/hello.sh"]);
    expect(disk.get(`${folder.slice(2)}/README.md`)).toBe(files["README.md"]);
    const written = writeFile.mock.calls.length;
    expect(await read({ name: "Hello world" })).toEqual(first);
    expect(writeFile).toHaveBeenCalledTimes(written);
  });

  it("keeps each skill's script when two names reduce to the same folder name", async () => {
    const check = (name: string) => ({ "scripts/check.sh": `#!/bin/sh\necho ${name}` });
    const { read, disk } = skillRun({
      kind: "fake",
      files: {},
      more: [
        skillRow("skill-a", "checker", check("a")),
        skillRow("skill-b", "Checker!", check("b")),
      ],
    });
    const first = (await read({ name: "checker" })) as { folder: string };
    const second = (await read({ name: "Checker!" })) as { folder: string };
    expect(first.folder).not.toEqual(second.folder);
    expect(disk.get(`${first.folder.slice(2)}/scripts/check.sh`)).toBe("#!/bin/sh\necho a");
    expect(disk.get(`${second.folder.slice(2)}/scripts/check.sh`)).toBe("#!/bin/sh\necho b");
  });

  it("writes nothing when one path leaves the skill folder", async () => {
    for (const bad of ["../escape.sh", "scripts/../../escape.sh", "/etc/passwd", "C:/x", "a\\b"]) {
      const { read, writeFile } = skillRun({ kind: "fake", files: { ...files, [bad]: "x" } });
      const answer = await read({ name: "Hello world" });
      expect(answer).not.toHaveProperty("folder");
      expect(answer).toMatchObject({ content: expect.stringContaining("hello.sh") });
      expect(writeFile).not.toHaveBeenCalled();
    }
  });

  it.each([
    ["no computer", { kind: "none" }],
    ["the user's own machine", { kind: "desktop" }],
    ["no shell in this run", { kind: "fake", shell: false }],
  ])("keeps today's answer with %s", async (_label, options) => {
    const { read, writeFile } = skillRun({ ...options, files });
    const answer = await read({ name: "Hello world" });
    expect(answer).toMatchObject({ files: ["README.md", "scripts/hello.sh"] });
    expect(answer).not.toHaveProperty("folder");
    expect(writeFile).not.toHaveBeenCalled();
  });

  it("leaves a skill with only text files as it was, without touching the computer", async () => {
    const { read, writeFile, getComputer } = skillRun({
      kind: "fake",
      files: { "README.md": "Read me", "references/guide.md": "#Guide" },
    });
    expect(await read({ name: "Hello world" })).toEqual({
      name: "Hello world",
      description: "Says hello",
      source: "user",
      readOnly: false,
      content: expect.stringContaining("hello.sh"),
      files: ["README.md", "references/guide.md"],
    });
    expect(getComputer).not.toHaveBeenCalled();
    expect(writeFile).not.toHaveBeenCalled();
  });

  it("places a skill whose only runnable file is under scripts/", async () => {
    const { read, writeFile } = skillRun({ kind: "fake", files: { "scripts/run.py": "print(1)" } });
    expect(await read({ name: "Hello world" })).toMatchObject({
      folder: expect.stringMatching(/^\.\/\.skills\/hello-world-[0-9a-f]{8}$/),
    });
    expect(writeFile).toHaveBeenCalled();
  });

  it("reads one file as text without writing", async () => {
    const { read, writeFile } = skillRun({ kind: "fake", files });
    expect(await read({ name: "Hello world", file: "README.md" })).toEqual({
      name: "Hello world",
      file: "README.md",
      content: "Read me",
    });
    expect(writeFile).not.toHaveBeenCalled();
  });
});

describe("routine tools on a bot this bot manages", () => {
  it("lists all of that bot's routines, wherever they post", async () => {
    const { ctx, call } = groupRun();
    const listed = (await taskTools.schedule_list!(
      ctx,
      call("schedule_list", { bot_name: "Other" }),
    )) as { note?: string; routines: { routineId: string; inThisChat?: boolean }[] };
    expect(listed.note).toBeUndefined();
    expect(listed.routines.map((row) => [row.routineId, row.inThisChat])).toEqual([
      ["routine-peer", undefined],
      ["routine-colleague", undefined],
    ]);
  });

  it("changes and cancels its routines, but only its owner changes what one does", async () => {
    const { ctx, call, deleteMany, updateMany } = groupRun();
    await expect(
      taskTools.schedule_update!(
        ctx,
        call("schedule_update", { bot_id: "other", routineId: "routine-peer", prompt: "New" }),
      ),
    ).resolves.toMatchObject({ ok: true, routineId: "routine-peer" });
    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ spaceId: "s", botId: "other", id: "routine-peer" }),
        data: { prompt: "New" },
      }),
    );
    await expect(
      taskTools.schedule_update!(
        ctx,
        call("schedule_update", { bot_id: "other", routineId: "routine-colleague", prompt: "x" }),
      ),
    ).resolves.toEqual({
      error:
        "Only the person who owns this routine can change it. You can still pause or resume it with active, or make the user their own copy with schedule_create.",
    });
    await expect(
      taskTools.schedule_cancel!(
        ctx,
        call("schedule_cancel", { bot_id: "other", name: "Colleague's" }),
      ),
    ).resolves.toEqual({ ok: true, routineId: "routine-colleague", name: "Colleague's" });
    expect(deleteMany).toHaveBeenCalledWith({
      where: {
        spaceId: "s",
        botId: "other",
        id: "routine-colleague",
        AND: [{ OR: [{ memberUserId: null }] }],
      },
    });
  });

  it("finds no bot outside the space, and naming itself keeps a group run to the group", async () => {
    const { ctx, call, deleteMany } = groupRun();
    await expect(
      taskTools.schedule_cancel!(
        ctx,
        call("schedule_cancel", { bot_id: "elsewhere", routineId: "routine-peer" }),
      ),
    ).resolves.toEqual({ error: 'No bot with id "elsewhere". Call list_fleet for ids.' });
    await expect(
      taskTools.schedule_cancel!(
        ctx,
        call("schedule_cancel", { bot_id: "other", routineId: "routine-dm" }),
      ),
    ).resolves.toEqual({ error: "Schedule not found." });
    await expect(
      taskTools.schedule_cancel!(
        ctx,
        call("schedule_cancel", { bot_id: "b", routineId: "routine-dm" }),
      ),
    ).resolves.toEqual({
      error: "That routine is not this group chat's. Change it from the bot's own chat.",
    });
    expect(deleteMany).not.toHaveBeenCalled();
  });
});
