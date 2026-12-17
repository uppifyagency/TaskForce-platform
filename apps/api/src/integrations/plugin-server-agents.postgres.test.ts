import { randomUUID } from "node:crypto";
import { createRouterClient } from "@orpc/server";
import type { PluginRepoFetcher } from "@rakazo/adapters";
import {
  EncryptedSecretStore,
  McpConnector,
  previewPluginInstall,
  withSecretPersistence,
} from "@rakazo/adapters";
import type { Actor, McpAgentAccess } from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import { createDb, runAsSystem, runAsTenant } from "@rakazo/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { RouterDeps } from "../router.js";
import { createRouter } from "../router.js";

const enabled = process.env.VERIFY_DATABASE === "1" && Boolean(process.env.DATABASE_URL);
const hostname = async () => [{ address: "203.0.113.10", family: 4 as const }];
const fetcher: PluginRepoFetcher = async (ref) => {
  const name = new URL(ref.gitUrl).pathname
    .split("/")
    .at(-1)
    ?.replace(/\.git$/, "");
  return {
    resolvedSha: "b".repeat(40),
    files: [
      { path: ".grok-plugin/plugin.json", content: JSON.stringify({ name }) },
      {
        path: "skills/orders/SKILL.md",
        content: `---\nname: ${name}-skill\ndescription: Example\n---\n\nFollow these steps.\n`,
      },
      {
        path: ".mcp.json",
        content: JSON.stringify({
          mcpServers: { orders: { type: "http", url: "https://tools.example.test/mcp" } },
        }),
      },
    ],
  };
};

async function fakeMcp(_input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  if ((init?.method ?? "GET") !== "POST") return new Response(null, { status: 405 });
  const message = JSON.parse(await new Response(init?.body).text());
  if (message.id === undefined) return new Response(null, { status: 202 });
  const result =
    message.method === "initialize"
      ? {
          protocolVersion: message.params.protocolVersion,
          capabilities: { tools: {} },
          serverInfo: { name: "orders", version: "1.0.0" },
        }
      : {
          tools: [
            {
              name: "lookup_order",
              description: "Look up an order",
              inputSchema: { type: "object" },
            },
          ],
        };
  return Response.json({ jsonrpc: "2.0", id: message.id, result });
}

describe.skipIf(!enabled)("plugin servers reach the bots chosen at install (PostgreSQL)", () => {
  let db: ReturnType<typeof createDb>;
  let prisma: PrismaClient;
  let connector: McpConnector;
  let actor: Actor;
  const suffix = randomUUID();
  const organizationId = `plugin-agents-org-${suffix}`;
  const userId = `plugin-agents-user-${suffix}`;
  const spaceId = `plugin-agents-space-${suffix}`;
  const otherSpaceId = `plugin-agents-other-space-${suffix}`;
  const bots = {
    chief: `plugin-agents-chief-${suffix}`,
    writer: `plugin-agents-writer-${suffix}`,
    elsewhere: `plugin-agents-elsewhere-${suffix}`,
  };
  const teammateId = `plugin-agents-teammate-${suffix}`;
  const teammateBotId = `plugin-agents-teammate-bot-${suffix}`;
  const secrets = new EncryptedSecretStore("fake-plugin-agents-test-encryption-key");
  const client = () =>
    createRouterClient(
      createRouter({
        prisma,
        secrets,
        pluginRepoFetcher: fetcher,
        remoteConnectors: { resolveHostname: hostname },
        events: { notify: vi.fn() },
        env: { webOrigin: "http://localhost:5173", defaultProvider: "fake", defaultModel: "fake" },
        dataDir: "/tmp/plugin-agents-db-test",
      } as unknown as RouterDeps),
      { context: { actor } },
    );
  const asActor = (fn: () => Promise<void>) => () => runAsTenant(actor, fn);
  const source = (name: string) => `https://github.com/example/${name}-${suffix}`;

  async function install(name: string, pluginBots?: McpAgentAccess, pluginParts?: ["skills"]) {
    const at = source(name);
    const { digest } = await previewPluginInstall({ source: at, fetcher });
    const row = await client().capabilities.install({
      kind: "plugin",
      name,
      source: at,
      config: {},
      pluginDigest: digest,
      pluginBots,
      pluginParts,
    });
    return row.id;
  }

  async function toolsOf(installId: string, botId: string, inSpace = spaceId) {
    const { slug } = await runAsSystem("plugin agents fixture", () =>
      prisma.mcpServer.findFirstOrThrow({ where: { installId } }),
    );
    const tools = await runAsTenant({ ...actor, spaceId: inSpace }, () =>
      connector.discoverTools({
        spaceId: inSpace,
        userId,
        botId,
        runId: randomUUID(),
        signal: new AbortController().signal,
      } as never),
    );
    return tools
      .filter((tool) => tool.name.startsWith(`mcp__${slug}__`))
      .map((tool) => tool.name.slice(`mcp__${slug}__`.length));
  }

  beforeAll(() =>
    runAsSystem("plugin agents fixture", async () => {
      db = createDb(process.env.DATABASE_URL!);
      prisma = withSecretPersistence(db.prisma, secrets);
      connector = new McpConnector(prisma, secrets, {
        network: { fetch: fakeMcp as typeof fetch, resolveHostname: hostname },
      });
      await prisma.user.create({
        data: { id: userId, name: "Plugin Agents", email: `${userId}@example.test` },
      });
      await prisma.organization.create({
        data: {
          id: organizationId,
          name: "Plugin Agents",
          slug: organizationId,
          createdAt: new Date(),
        },
      });
      await prisma.member.create({
        data: { id: randomUUID(), organizationId, userId, role: "owner", createdAt: new Date() },
      });
      for (const [id, isDefault] of [
        [spaceId, true],
        [otherSpaceId, false],
      ] as const)
        await prisma.space.create({
          data: { id, organizationId, name: id, isDefault, createdByUserId: userId },
        });
      for (const [name, id] of Object.entries(bots))
        await prisma.bot.create({
          data: {
            id,
            spaceId: id === bots.elsewhere ? otherSpaceId : spaceId,
            userId,
            name,
            color: "blue",
          },
        });
      await prisma.user.create({
        data: { id: teammateId, name: "Teammate", email: `${teammateId}@example.test` },
      });
      await prisma.bot.create({
        data: { id: teammateBotId, spaceId, userId: teammateId, name: "shared", color: "green" },
      });
      actor = { spaceId, userId, email: `${userId}@example.test`, isDeploymentOwner: false };
    }),
  );
  afterAll(() =>
    runAsSystem("plugin agents fixture", async () => {
      await connector?.close();
      if (prisma) {
        await prisma.organization.deleteMany({ where: { id: organizationId } });
        await prisma.user.deleteMany({ where: { id: { in: [userId, teammateId] } } });
        await prisma.$disconnect();
        await db.pool.end();
      }
      await secrets.close();
    }),
  );

  it(
    "reaches no bot unless the person chose some",
    asActor(async () => {
      const installId = await install("unchosen");
      expect(await prisma.botMcpServer.count({ where: { server: { installId } } })).toBe(0);
      expect(await toolsOf(installId, bots.chief)).toEqual([]);
    }),
  );

  it(
    "gives all bots of this space the server, and none in another space",
    asActor(async () => {
      const installId = await install("everyone", { allBots: true, botIds: [] });
      const server = await prisma.mcpServer.findFirstOrThrow({ where: { installId } });
      expect(server.allBots).toBe(false);
      expect(await toolsOf(installId, bots.chief)).toEqual(["lookup_order"]);
      expect(await toolsOf(installId, bots.writer)).toEqual(["lookup_order"]);
      expect(await toolsOf(installId, teammateBotId)).toEqual(["lookup_order"]);
      expect(await toolsOf(installId, bots.elsewhere, otherSpaceId)).toEqual([]);
    }),
  );

  it(
    "gives only the chosen bots the server",
    asActor(async () => {
      const installId = await install("writer-only", { allBots: false, botIds: [bots.writer] });
      expect(await toolsOf(installId, bots.writer)).toEqual(["lookup_order"]);
      expect(await toolsOf(installId, bots.chief)).toEqual([]);
    }),
  );

  it(
    "gives a teammate's bot in this space the server, kept as the installer's",
    asActor(async () => {
      const installId = await install("teammate", { allBots: false, botIds: [teammateBotId] });
      const rows = await prisma.botMcpServer.findMany({ where: { server: { installId } } });
      expect(rows.map(({ botId, userId }) => ({ botId, userId }))).toEqual([
        { botId: teammateBotId, userId },
      ]);
      expect(await toolsOf(installId, teammateBotId)).toEqual(["lookup_order"]);
    }),
  );

  it(
    "refuses a bot of another space and installs nothing",
    asActor(async () => {
      await expect(
        install("cross-space", { allBots: false, botIds: [bots.elsewhere] }),
      ).rejects.toThrow();
      expect(
        await prisma.capabilityInstall.count({ where: { source: { contains: "cross-space" } } }),
      ).toBe(0);
    }),
  );

  it(
    "gives the chosen bots a connector added after the skills",
    asActor(async () => {
      const id = await install("skills-first", undefined, ["skills"]);
      await client().capabilities.pluginParts({
        id,
        parts: ["skills", "connector"],
        bots: { allBots: false, botIds: [bots.chief] },
      });
      expect(await toolsOf(id, bots.chief)).toEqual(["lookup_order"]);
      expect(await toolsOf(id, bots.writer)).toEqual([]);
    }),
  );
});
