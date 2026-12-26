import type { ComputerEgressSetting, ScreenNetworkMode } from "./computer-spec.js";

/**
 * How computers get their network, from SANDBOX_COMPUTER_NETWORK_MODE. Unset gives each bot its
 * own bridge network. A value is a network mode the container engine provides as is, for a host
 * whose kernel has no bridge driver: a user-mode network gives each computer its own namespace.
 */
export type ComputerNetworkPlan =
  | { kind: "per_bot_bridge" }
  | { kind: "runtime_mode"; mode: string };

// host shares the host's ports, container: another computer's namespace, none has no network,
// and bridge or default is the bridge this option exists to avoid.
const RESERVED_NETWORK_MODES = new Set(["host", "none", "bridge", "default", "container"]);

export function resolveComputerNetworkPlan(
  value = process.env.SANDBOX_COMPUTER_NETWORK_MODE,
): ComputerNetworkPlan {
  const mode = (value ?? "").trim();
  if (!mode) return { kind: "per_bot_bridge" };
  if (!/^[A-Za-z0-9_.:=,-]+$/.test(mode))
    throw new Error(`Unsupported SANDBOX_COMPUTER_NETWORK_MODE value: ${mode}`);
  const name = mode.split(":")[0]!.toLowerCase();
  if (RESERVED_NETWORK_MODES.has(name))
    throw new Error(
      `SANDBOX_COMPUTER_NETWORK_MODE cannot be ${name}: use a user-mode network such as slirp4netns, or unset it for per-bot networks`,
    );
  return { kind: "runtime_mode", mode };
}

/**
 * Checks the settings a runtime network mode depends on and returns the egress it allows. Such a
 * computer has no address the supervisor can dial, so screens and control use loopback ports, and
 * restricted egress, enforced on the per-bot bridge, is not available.
 */
export function computerEgressForNetworkPlan(input: {
  plan: ComputerNetworkPlan;
  screenNetwork: ScreenNetworkMode;
  controlViaLoopback: boolean;
  egress: ComputerEgressSetting;
}): ComputerEgressSetting {
  if (input.plan.kind === "per_bot_bridge") return input.egress;
  if (input.screenNetwork !== "published" || !input.controlViaLoopback)
    throw new Error(
      "SANDBOX_COMPUTER_NETWORK_MODE requires SANDBOX_SCREEN_NETWORK=published and SANDBOX_CONTROL_VIA_LOOPBACK=true",
    );
  if (input.egress === "restricted")
    throw new Error(
      "SANDBOX_COMPUTER_EGRESS=restricted needs per-bot networks: set SANDBOX_COMPUTER_EGRESS to open or auto, or unset SANDBOX_COMPUTER_NETWORK_MODE",
    );
  return "open";
}
