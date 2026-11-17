import { describe, expect, it } from "vitest";
import {
  computerEgressForNetworkPlan,
  computerGroupAddMatches,
  containerCreateOptions,
  resolveComputerGroupAdd,
  resolveComputerNetworkPlan,
} from "./computer-spec.js";

describe("computer network plan", () => {
  it("keeps per-bot bridges when no mode is set", () => {
    for (const value of [undefined, "", "  "])
      expect(resolveComputerNetworkPlan(value)).toEqual({ kind: "per_bot_bridge" });
  });

  it("hands a user-mode network to the engine as is", () => {
    for (const mode of ["slirp4netns", "slirp4netns:allow_host_loopback=true,mtu=1500", "pasta"])
      expect(resolveComputerNetworkPlan(mode)).toEqual({ kind: "runtime_mode", mode });
  });

  it.each([
    "host",
    "HOST",
    "none",
    "bridge",
    "default",
    "container:other-computer",
    "bridge:opt=1",
  ])("refuses the reserved mode %s", (value) => {
    expect(() => resolveComputerNetworkPlan(value)).toThrow(/SANDBOX_COMPUTER_NETWORK_MODE/);
  });

  it.each(["ns:/proc/1/ns/net", "slirp4netns opt", "mode;rm", "a/b"])(
    "refuses the malformed mode %s",
    (value) => {
      expect(() => resolveComputerNetworkPlan(value)).toThrow(/SANDBOX_COMPUTER_NETWORK_MODE/);
    },
  );
});

describe("computer supplementary groups", () => {
  it("parses numeric group ids without duplicates", () => {
    expect(resolveComputerGroupAdd(undefined)).toEqual([]);
    expect(resolveComputerGroupAdd(" ")).toEqual([]);
    expect(resolveComputerGroupAdd("3003")).toEqual(["3003"]);
    expect(resolveComputerGroupAdd("3003, 3004,3003,03004")).toEqual(["3003", "3004"]);
    expect(resolveComputerGroupAdd("0,4294967294")).toEqual(["0", "4294967294"]);
  });

  it.each(["inet", "3003,", "3003,,3004", "-1", "1.5", "4294967295", "12345678901"])(
    "refuses the malformed list %s",
    (value) => {
      expect(() => resolveComputerGroupAdd(value)).toThrow(/SANDBOX_COMPUTER_GROUP_ADD/);
    },
  );

  it("matches an existing computer's groups in any order", () => {
    expect(computerGroupAddMatches(undefined, [])).toBe(true);
    expect(computerGroupAddMatches(["3004", "3003"], ["3003", "3004"])).toBe(true);
    expect(computerGroupAddMatches(null, ["3003"])).toBe(false);
    expect(computerGroupAddMatches(["3003"], [])).toBe(false);
  });
});

describe("computer create options", () => {
  const base = { name: "rakazo-bot-x", image: "img", botId: "x", spaceId: "s", homePath: "/h" };

  it("leaves today's network and groups unchanged by default", () => {
    const { HostConfig } = containerCreateOptions(base);
    expect(HostConfig.NetworkMode).toBe("bridge");
    expect(HostConfig).not.toHaveProperty("GroupAdd");
    expect(containerCreateOptions({ ...base, groupAdd: [] }).HostConfig).not.toHaveProperty(
      "GroupAdd",
    );
  });

  it("creates the computer on the runtime mode with the configured groups", () => {
    const { HostConfig } = containerCreateOptions({
      ...base,
      networkMode: "slirp4netns",
      groupAdd: ["3003"],
    });
    expect(HostConfig).toMatchObject({ NetworkMode: "slirp4netns", GroupAdd: ["3003"] });
  });
});

describe("runtime network mode settings", () => {
  const runtime = { kind: "runtime_mode", mode: "slirp4netns" } as const;
  const valid = {
    plan: runtime,
    screenNetwork: "published",
    controlViaLoopback: true,
    egress: "open",
  } as const;

  it("leaves every setting as is with per-bot bridges", () => {
    for (const egress of ["open", "auto", "restricted"] as const)
      expect(
        computerEgressForNetworkPlan({
          plan: { kind: "per_bot_bridge" },
          screenNetwork: "isolated",
          controlViaLoopback: false,
          egress,
        }),
      ).toBe(egress);
  });

  it("runs open egress, and auto as open, with loopback screens and control", () => {
    expect(computerEgressForNetworkPlan(valid)).toBe("open");
    expect(computerEgressForNetworkPlan({ ...valid, egress: "auto" })).toBe("open");
  });

  it.each([
    { screenNetwork: "internal" },
    { screenNetwork: "isolated" },
    { controlViaLoopback: false },
  ] as const)("requires loopback screens and control: %o", (change) => {
    expect(() => computerEgressForNetworkPlan({ ...valid, ...change })).toThrow(
      /SANDBOX_SCREEN_NETWORK=published and SANDBOX_CONTROL_VIA_LOOPBACK=true/,
    );
  });

  it("refuses restricted egress", () => {
    expect(() => computerEgressForNetworkPlan({ ...valid, egress: "restricted" })).toThrow(
      /SANDBOX_COMPUTER_EGRESS.*SANDBOX_COMPUTER_NETWORK_MODE/,
    );
  });
});
