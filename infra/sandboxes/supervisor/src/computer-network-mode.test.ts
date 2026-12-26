import type * as NodeFsPromises from "node:fs/promises";
import path from "node:path";
import { resolveSupervisorToken } from "@rakazo/core/node/secrets-guard";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { COMPUTER_CONTROL_PORT, hostComputerUser } from "./computer-spec.js";

const mocks = vi.hoisted(() => ({
  docker: {
    version: vi.fn(),
    getImage: vi.fn(),
    getContainer: vi.fn(),
    listContainers: vi.fn(),
    createContainer: vi.fn(),
    createNetwork: vi.fn(),
    getNetwork: vi.fn(),
    listNetworks: vi.fn(),
  },
  verifyRestrictedEgress: vi.fn(),
}));
vi.mock("dockerode", () => ({
  default: class {
    version = mocks.docker.version;
    getImage = mocks.docker.getImage;
    getContainer = mocks.docker.getContainer;
    listContainers = mocks.docker.listContainers;
    createContainer = mocks.docker.createContainer;
    createNetwork = mocks.docker.createNetwork;
    getNetwork = mocks.docker.getNetwork;
    listNetworks = mocks.docker.listNetworks;
  },
}));
vi.mock("./home-ownership.js", () => ({ assertComputerHomeWritable: vi.fn() }));
vi.mock("./egress-probe.js", () => ({
  EgressNotEnforced: class EgressNotEnforced extends Error {},
  verifyRestrictedEgress: mocks.verifyRestrictedEgress,
}));
vi.mock("node:fs/promises", async (importOriginal) => ({
  ...(await importOriginal<typeof NodeFsPromises>()),
  mkdir: vi.fn(),
}));

const MODE = "slirp4netns";
const labels = { "rakazo.managed": "true", "rakazo.botId": "bot", "rakazo.spaceId": "space" };
const headers = {
  authorization: `Bearer ${resolveSupervisorToken(process.env)}`,
  "content-type": "application/json",
  "x-rakazo-bot-id": "bot",
  "x-rakazo-space-id": "space",
};

beforeEach(() => {
  vi.resetModules();
  vi.resetAllMocks();
  vi.unstubAllEnvs();
  vi.stubEnv("HOSTNAME", "");
  vi.stubEnv("DATA_DIR", "/tmp/rakazo-network-mode-test");
  vi.stubEnv("SANDBOX_SCREEN_NETWORK", "published");
  vi.stubEnv("SANDBOX_CONTROL_VIA_LOOPBACK", "true");
  vi.stubEnv("SANDBOX_COMPUTER_NETWORK_MODE", MODE);
  vi.stubEnv("SANDBOX_COMPUTER_GROUP_ADD", "3003");
  vi.stubEnv("SANDBOX_COMPUTER_EGRESS", "auto");
  mocks.docker.getImage.mockReturnValue({ inspect: vi.fn().mockResolvedValue({ Id: "image" }) });
  mocks.docker.createContainer.mockResolvedValue({
    id: "new-computer",
    start: vi.fn().mockResolvedValue(undefined),
  });
});

function existingComputer(hostConfig: Record<string, unknown> = {}, running = true) {
  const container = {
    id: "computer",
    inspect: vi.fn().mockResolvedValue({
      Id: "computer",
      Image: "image",
      Config: { User: hostComputerUser(), Labels: labels, Env: [] },
      State: { Running: running },
      HostConfig: {
        NetworkMode: MODE,
        GroupAdd: ["3003"],
        PortBindings: {
          [`${COMPUTER_CONTROL_PORT}/tcp`]: [{ HostIp: "127.0.0.1", HostPort: "" }],
        },
        Mounts: [],
        ...hostConfig,
      },
      // A user-mode network is not a Docker network, so the computer lists no endpoint.
      NetworkSettings: { Networks: {} },
    }),
    start: vi.fn().mockResolvedValue(undefined),
    stop: vi.fn().mockResolvedValue(undefined),
    remove: vi.fn().mockResolvedValue(undefined),
  };
  mocks.docker.getContainer.mockReturnValue(container);
  mocks.docker.listContainers.mockResolvedValue([{ Id: container.id, Labels: labels }]);
  return container;
}

async function request(
  route: string,
  method: string,
  body?: unknown,
  extraHeaders: Record<string, string> = {},
) {
  const { supervisorApp } = await import("./index.js");
  return supervisorApp.request(route, {
    method,
    headers: { ...headers, ...extraHeaders },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

const provision = () =>
  request("/computers", "POST", {
    botId: "bot",
    spaceId: "space",
    homePath: path.join(process.env.DATA_DIR!, "homes", "bot"),
  });

describe("computers on a runtime network mode", () => {
  it("creates the computer on the mode with its groups and no network of its own", async () => {
    mocks.docker.listContainers.mockResolvedValue([]);
    const response = await provision();
    expect(response.status).toBe(200);
    expect(mocks.docker.createContainer).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        HostConfig: expect.objectContaining({ NetworkMode: MODE, GroupAdd: ["3003"] }),
      }),
    );
    expect(mocks.docker.createNetwork).not.toHaveBeenCalled();
    expect(mocks.docker.getNetwork).not.toHaveBeenCalled();
    // auto egress runs open without probing, since the probe needs a bridge network.
    expect(mocks.verifyRestrictedEgress).not.toHaveBeenCalled();
  });

  it.each([
    { state: "running", running: true },
    { state: "stopped", running: false },
  ])("resumes a $state computer already on the mode", async ({ running }) => {
    const container = existingComputer({}, running);
    const response = await provision();
    expect(await response.json()).toMatchObject({ id: "computer", resumed: true });
    expect(container.start).toHaveBeenCalledTimes(running ? 0 : 1);
    expect(mocks.docker.createContainer).not.toHaveBeenCalled();
    expect(mocks.docker.createNetwork).not.toHaveBeenCalled();
    expect(mocks.docker.getNetwork).not.toHaveBeenCalled();
  });

  it.each([
    { change: "per-bot network", hostConfig: { NetworkMode: "rakazo-computer-bot" } },
    { change: "groups", hostConfig: { GroupAdd: null } },
  ])("replaces a computer with other $change", async ({ hostConfig }) => {
    const container = existingComputer(hostConfig);
    const response = await provision();
    expect(await response.json()).toMatchObject({ id: "new-computer", resumed: false });
    expect(container.remove).toHaveBeenCalledWith({ force: true });
    expect(mocks.docker.createNetwork).not.toHaveBeenCalled();
  });

  it("stops and deletes a computer without touching networks", async () => {
    existingComputer({}, false);
    expect((await request("/computers/computer/stop", "POST")).status).toBe(200);
    expect((await request("/computers/computer", "DELETE")).status).toBe(200);
    expect(mocks.docker.getNetwork).not.toHaveBeenCalled();
    expect(mocks.docker.listNetworks).not.toHaveBeenCalled();
  });

  it("discards a running computer without touching networks", async () => {
    const container = existingComputer();
    const response = await request("/computers/computer/stop", "POST", undefined, {
      "x-rakazo-discard-unsaved": "1",
    });
    expect(response.status).toBe(200);
    expect(container.stop).toHaveBeenCalledOnce();
    expect(mocks.docker.getNetwork).not.toHaveBeenCalled();
    expect(mocks.docker.listNetworks).not.toHaveBeenCalled();
  });

  it("refuses to start without loopback control", async () => {
    vi.stubEnv("SANDBOX_CONTROL_VIA_LOOPBACK", "false");
    await expect(import("./index.js")).rejects.toThrow(/SANDBOX_CONTROL_VIA_LOOPBACK=true/);
  });
});
