import type { ComputerEgressSetting, ScreenNetworkMode } from "./computer-spec.js";

// The user-mode networks that give each computer a namespace of its own. Any other value could be
// the host's network, another container's, or a named network every bot would share. Options are
// refused too: some open the host's loopback, where other computers' screens are published, and an
// engine may not report them back, so the supervisor could not tell when they changed.
const USER_NETWORK_MODES = ["slirp4netns", "pasta"] as const;

/**
 * How computers get their network, from SANDBOX_COMPUTER_NETWORK_MODE. Unset gives each bot its
 * own bridge network. A value is a user-mode network from the container engine, for a host whose
 * kernel has no bridge driver.
 */
export type ComputerNetworkPlan =
  | { kind: "per_bot_bridge" }
  | { kind: "runtime_mode"; mode: (typeof USER_NETWORK_MODES)[number] };

export function resolveComputerNetworkPlan(
  value = process.env.SANDBOX_COMPUTER_NETWORK_MODE,
): ComputerNetworkPlan {
  const name = (value ?? "").trim();
  if (!name) return { kind: "per_bot_bridge" };
  const mode = USER_NETWORK_MODES.find((candidate) => candidate === name);
  if (!mode)
    throw new Error(
      `Unsupported SANDBOX_COMPUTER_NETWORK_MODE value: ${name}. Use ${USER_NETWORK_MODES.join(" or ")} without options, or unset it for per-bot networks`,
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
