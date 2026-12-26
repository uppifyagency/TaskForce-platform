import { ORPCError } from "@orpc/server";
import type { AgentImportErrorReason } from "@rakazo/contracts";
import { isAbortError, isTimeoutError } from "@rakazo/core";
import { isUniqueViolation } from "@rakazo/db";

/** The provider's own error text is never passed on: it can echo details of the request. */
export function keyCheckFailure(error: unknown, providerName: string) {
  if (signalAborted(error)) return error;
  const message = error instanceof Error ? error.message.toLowerCase() : "";
  const reason: AgentImportErrorReason = message.includes("rejected")
    ? "key_rejected"
    : message.includes("could not verify")
      ? "key_unverified"
      : "key_check_failed";
  return new ORPCError("BAD_REQUEST", {
    message: `The ${providerName} API key could not be connected.`,
    data: { reason, provider: providerName },
  });
}

function signalAborted(error: unknown): boolean {
  return isAbortError(error) || isTimeoutError(error);
}

export function refused(
  code: "BAD_REQUEST" | "CONFLICT" | "NOT_FOUND" | "PRECONDITION_FAILED",
  reason: AgentImportErrorReason,
  message: string,
  botId?: string,
) {
  return new ORPCError(code, { message, data: botId ? { reason, botId } : { reason } });
}

export function conflict(message: string) {
  return (error: unknown): never => {
    if (isUniqueViolation(error)) throw refused("CONFLICT", "name_just_taken", message);
    throw error;
  };
}
