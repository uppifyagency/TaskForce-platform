import type { PortableFile } from "@rakazo/adapter-kit";
import { describe, expect, it, vi } from "vitest";
import type { RunContext } from "../assembly/run-context.js";
import type { ToolCall } from "./run-tool-gate.js";
import { taskTools } from "./run-tools-tasks.js";

type Row = { id: string; name: string; threadId: string | null; spaceId: string; botId: string };

/**
 * The bot's routines in its own chat, the group and none (made on the web), plus another member's
 * in the group, filtered like the database would.
 */
function groupRun() {
  const rows: Row[] = [
    { id: "routine-dm", name: "Daily check", threadId: "dm-thread", spaceId: "s", botId: "b" },
    { id: "routine-group", name: "Digest", threadId: "group-thread", spaceId: "s", botId: "b" },
    { id: "routine-web", name: "Weekly", threadId: null, spaceId: "s", botId: "b" },
    { id: "routine-peer", name: "Peer", threadId: "group-thread", spaceId: "s", botId: "other" },
  ];
  const matches = (where: Record<string, unknown>) =>
    rows.filter((row) =>
      (["id", "name", "threadId", "spaceId", "botId"] as const).every(
        (key) => where[key] === undefined || where[key] === row[key],
      ),
    );
  const findMany = vi.fn(async ({ where }: { where: Record<string, unknown> }) =>
    matches(where).map((row) => ({ ...row, prompt: "p", crons: ["0 9 * * *"], active: true })),
  );
  const findFirst = vi.fn(
    async ({ where }: { where: Record<string, unknown> }) => matches(where)[0] ?? null,
  );
  const deleteMany = vi.fn(async () => ({ count: 1 }));
  const ctx = {
    deps: {
      prisma: {
        routine: { findMany, findFirst, deleteMany, updateMany: vi.fn() },
        scratchpadItem: { findMany: vi.fn(async () => []) },
        taughtSkill: { findMany: vi.fn(async () => []) },
        agentSkill: { findMany: vi.fn(async () => []) },
      },
      jobs: { cancel: vi.fn(async () => undefined) },
    },
    run: { id: "run-1", spaceId: "s", userId: "u", threadId: "group-thread" },
    bot: { id: "b", name: "Bot" },
    thread: { id: "group-thread", groupId: "group-1" },
    tools: { offered: [] },
  } as unknown as RunContext;
  const call = (name: string, args: Record<string, unknown> = {}) =>
    ({ name, args, finish: async (result: unknown) => result }) as unknown as ToolCall;
  return { ctx, call, deleteMany };
}

describe("routine tools in a group run", () => {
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
  const getComputer = vi.fn(async () => ({
    id: "c",
    botId: "b",
    kind: options.kind,
    providerRef: "c",
  }));
  const ctx = {
    deps: {
      prisma: {
        agentSkill: {
          findMany: vi.fn(async () => rows),
          findFirst: vi.fn(async ({ where }: { where: { id: string } }) => ({
            files: rows.find((row) => row.id === where.id)?.files,
          })),
        },
      },
      sandbox: { writeFile },
    },
    run: { id: "run-1", spaceId: "s", userId: "u", threadId: "t" },
    bot: { id: "b", name: "Bot" },
    thread: { id: "t", groupId: null },
    tools: { offered: [], builtins: options.shell === false ? [] : [{ name: "shell" }] },
    computer: {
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

  it("writes the skill's files to its folder and answers the folder, the same on every read", async () => {
    const { read, writeFile } = skillRun({ kind: "fake", files });
    const first = await read({ name: "Hello world" });
    expect(first).toMatchObject({
      folderOnComputer: expect.stringMatching(/^skills\/hello-world-[0-9a-f]{8}$/),
      files: ["README.md", "scripts/hello.sh"],
    });
    const { folderOnComputer } = first as { folderOnComputer: string };
    const written = writeFile.mock.calls.map((args) => (args as unknown[])[1]);
    expect(written).toEqual(
      expect.arrayContaining([
        {
          path: `${folderOnComputer}/scripts/hello.sh`,
          content: expect.any(Uint8Array),
          executable: true,
        },
        {
          path: `${folderOnComputer}/README.md`,
          content: expect.any(Uint8Array),
          executable: false,
        },
      ]),
    );
    expect(await read({ name: "Hello world" })).toEqual(first);
    expect(writeFile.mock.calls.map((args) => (args as unknown[])[1])).toEqual([
      ...written,
      ...written,
    ]);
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
    const first = (await read({ name: "checker" })) as { folderOnComputer: string };
    const second = (await read({ name: "Checker!" })) as { folderOnComputer: string };
    expect(first.folderOnComputer).not.toEqual(second.folderOnComputer);
    expect(disk.get(`${first.folderOnComputer}/scripts/check.sh`)).toBe("#!/bin/sh\necho a");
    expect(disk.get(`${second.folderOnComputer}/scripts/check.sh`)).toBe("#!/bin/sh\necho b");
  });

  it("writes nothing when one path leaves the skill folder", async () => {
    for (const bad of ["../escape.sh", "scripts/../../escape.sh", "/etc/passwd", "C:/x", "a\\b"]) {
      const { read, writeFile } = skillRun({ kind: "fake", files: { ...files, [bad]: "x" } });
      const answer = await read({ name: "Hello world" });
      expect(answer).not.toHaveProperty("folderOnComputer");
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
    expect(answer).not.toHaveProperty("folderOnComputer");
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
      folderOnComputer: expect.stringMatching(/^skills\/hello-world-[0-9a-f]{8}$/),
    });
    expect(writeFile).toHaveBeenCalledTimes(1);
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
