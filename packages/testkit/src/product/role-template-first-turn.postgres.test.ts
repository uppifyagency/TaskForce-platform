import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { ComposioConnector, FakeComposioClient } from "@rakazo/adapters";
import type { Bot, MessageBlock } from "@rakazo/contracts";
import { findBotTemplate } from "@rakazo/core";
import { describe, expect, it } from "vitest";
import { sessionCookieHeader } from "../index.js";
import type { ModelEmulatorRequest } from "../model-emulator.js";
import { startModelEmulator } from "../model-emulator.js";
import { asSystem } from "../system-db.js";

type App = { request: (input: string, init?: RequestInit) => Response | Promise<Response> };
type Created = { bot: Bot; created: boolean };
const databaseAvailable = process.env.VERIFY_DATABASE === "1" && Boolean(process.env.DATABASE_URL);
const fixtureOrigin = "http://127.0.0.1:5173";

const webBuilder = findBotTemplate("web-builder")!;
const copywriter = findBotTemplate("copywriter")!;
const briefing = findBotTemplate("morning-briefing")!;

const toolNames = (request: ModelEmulatorRequest) =>
  (request.tools ?? []).map((tool) => tool.function.name);
const said = (request: ModelEmulatorRequest) => JSON.stringify(request.messages);

describe.skipIf(!databaseAvailable)("a role template's bot opens its chat", () => {
  it("asks once for the company, saves it to shared memory, and the next role bot asks for work", async () => {
    const fixtureKey = "role-first-turn-fixture-key";
    const model = await startModelEmulator({
      apiKey: fixtureKey,
      steps: [
        {
          expect(request) {
            expect(said(request)).toContain("There is no company profile in shared memory yet");
            expect(toolNames(request)).toContain("ask_user");
            expect(toolNames(request)).not.toContain("save_shared_memory");
          },
          response: {
            type: "tool",
            id: "company-question",
            name: "ask_user",
            arguments: {
              question:
                "Hi! I build your web pages. What is your company called, and what does it sell?",
              options: ["A shop", "A local service"],
            },
          },
        },
        {
          expect(request) {
            expect(said(request)).toContain("Acme Bakery");
            expect(JSON.stringify(request.tools)).toContain("save_shared_memory");
          },
          response: {
            type: "tool",
            id: "find-save",
            name: "find_tool",
            arguments: { names: ["save_shared_memory"] },
          },
        },
        {
          expect() {},
          response: {
            type: "tool",
            id: "save-profile",
            name: "use_tool",
            arguments: {
              name: "save_shared_memory",
              arguments: {
                path: "company/profile.md",
                content: "# Acme Bakery\n\nSourdough bread.",
              },
            },
          },
        },
        { expect() {}, response: { type: "text", text: "Saved." } },
        {
          expect(request) {
            expect(said(request)).toContain("asks what to work on first");
            expect(said(request)).not.toContain("There is no company profile");
          },
          response: {
            type: "tool",
            id: "work-question",
            name: "ask_user",
            arguments: {
              question: "Hi! I write your copy. What should I write first?",
              options: ["A blog post", "A product page"],
            },
          },
        },
      ],
    });
    const dataDir = await mkdtemp(path.join(tmpdir(), "rakazo-role-first-turn-"));
    let stop: (() => Promise<void>) | undefined;
    try {
      const { createApp } = await import("@rakazo/api/app");
      const handles = await createApp({
        databaseUrl: process.env.DATABASE_URL!,
        realtimeDatabaseUrl: process.env.DATABASE_URL!,
        authUrl: fixtureOrigin,
        webOrigin: fixtureOrigin,
        dataDir,
        sandboxProvider: "fake",
        agentRuntime: "pi",
        wakeupDriver: "memory",
        signupsEnabled: "true",
        composio: new ComposioConnector({ client: new FakeComposioClient() }),
        encryptionKey: "offline-model-fixture-encryption-key",
      });
      stop = handles.stop;
      const { app } = handles;
      const db = asSystem(handles.prisma);
      const signup = await app.request("/api/auth/sign-up/email", {
        method: "POST",
        headers: { "content-type": "application/json", origin: fixtureOrigin },
        body: JSON.stringify({
          email: `role-first-turn-${randomUUID()}@rakazo.test`,
          password: "password12",
          name: "Ada Baker",
        }),
      });
      expect(signup.status).toBeLessThan(400);
      const cookie = sessionCookieHeader(signup);
      await rpc(app, cookie, "models/connect", {
        provider: model.model.provider,
        modelId: model.model.id,
        baseUrl: model.baseUrl,
        apiKey: fixtureKey,
        contextWindow: 160_000,
        maxTokens: 4096,
      });
      const create = (template: { id: string; version: number }) =>
        rpc<Created>(app, cookie, "bots/createFromTemplate", {
          templateId: template.id,
          version: template.version,
        });
      const runsOf = (botId: string) =>
        db.run.findMany({ where: { botId }, select: { status: true, trigger: true } });
      const settled = async (botId: string, status: string) => {
        await expect
          .poll(
            async () => {
              const runs = await runsOf(botId);
              if (runs.some((run) => run.status === "failed")) model.assertComplete();
              return runs.map((run) => run.status);
            },
            { timeout: 20_000, interval: 100 },
          )
          .toEqual([status]);
      };

      const [first, second] = await Promise.all([create(webBuilder), create(webBuilder)]);
      expect(first.bot.id).toBe(second.bot.id);
      const builder = first.bot;
      await settled(builder.id, "waiting_input");
      expect(await runsOf(builder.id)).toEqual([{ status: "waiting_input", trigger: "created" }]);
      const asked = await db.message.findMany({
        where: { threadId: builder.threadId!, role: "bot" },
        orderBy: { createdAt: "asc" },
      });
      expect(asked.flatMap((message) => message.blocks as MessageBlock[])).toContainEqual(
        expect.objectContaining({
          kind: "ask",
          text: "Hi! I build your web pages. What is your company called, and what does it sell?",
        }),
      );

      await rpc(app, cookie, "threads/send", {
        botId: builder.id,
        text: "Acme Bakery, we sell sourdough bread",
      });
      const approvalCard = async () =>
        (
          await db.message.findMany({
            where: { threadId: builder.threadId!, role: "bot" },
            select: { id: true, runId: true, blocks: true },
          })
        ).find((message) =>
          (message.blocks as MessageBlock[]).some(
            (block) => block.kind === "ask" && block.text === "Review before save_shared_memory",
          ),
        );
      await expect.poll(approvalCard, { timeout: 20_000, interval: 100 }).toBeTruthy();
      const approval = (await approvalCard())!;
      await rpc(app, cookie, "threads/answer", {
        botId: builder.id,
        runId: approval.runId,
        messageId: approval.id,
        answer: "allow",
      });
      await settled(builder.id, "completed");
      const profile = await db.memoryDocument.findFirst({
        where: { spaceId: builder.spaceId, scope: "user", path: "company/profile.md" },
        select: { content: true },
      });
      expect(profile?.content).toBe("# Acme Bakery\n\nSourdough bread.");

      const writer = await create(copywriter);
      await settled(writer.bot.id, "waiting_input");

      const older = await create(briefing);
      expect(older.created).toBe(true);
      expect(await runsOf(older.bot.id)).toEqual([]);
      model.assertComplete();
    } finally {
      try {
        await stop?.();
      } finally {
        await model.close();
        await rm(dataDir, { recursive: true, force: true });
      }
    }
  }, 90_000);
});

async function rpc<T>(
  app: App,
  cookie: string,
  procedure: string,
  input: unknown = {},
): Promise<T> {
  const response = await app.request(`/rpc/${procedure}`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie, origin: fixtureOrigin },
    body: JSON.stringify({ json: input }),
  });
  const body = (await response.json()) as { json?: T; error?: { message?: string } };
  if (response.status >= 400 || body.error)
    throw new Error(`${procedure}: ${body.error?.message ?? response.status}`);
  return body.json as T;
}
