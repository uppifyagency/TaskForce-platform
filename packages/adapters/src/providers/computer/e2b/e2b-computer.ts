import type { ComputerProviderDefinition } from "../../../computers/computer-provider-descriptor.js";
import {
  REMOTE_LINUX_COMPUTER_CAPABILITIES,
  raw,
} from "../../../computers/computer-provider-descriptor.js";

export const e2bComputer: ComputerProviderDefinition = {
  capabilities: {
    ...REMOTE_LINUX_COMPUTER_CAPABILITIES,
    remoteDiskMount: "in-guest",
  },
  env: { e2bApiKey: { name: "E2B_API_KEY", read: raw, required: true } },
  settings: {
    displayName: "E2B",
    fields: [{ key: "apiKey", option: "e2bApiKey", label: "API key", kind: "secret" }],
  },
  async create(opts) {
    const { E2BSandboxProvider } = await import("./e2b-sandbox.js");
    return new E2BSandboxProvider(opts.e2bApiKey!);
  },
};
