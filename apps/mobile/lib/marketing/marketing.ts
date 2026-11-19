import { plural, t } from "@lingui/core/macro";
import type {
  BotDeliveries,
  ContactSourceKind,
  RecentDelivery,
  RpcOutput,
} from "@rakazo/contracts";
import type { Href } from "expo-router";
import { queryClient, rpcQuery } from "../query/query";

/** Keep the current month's view mounted while the requested month loads in this Space. */
export function monthlyMarketingQuery<P extends "marketing/summary" | "marketing/figures">(
  procedure: P,
  month?: string,
) {
  const current = rpcQuery(procedure, {});
  return {
    ...rpcQuery(procedure, month ? { month } : {}),
    placeholderData: (): RpcOutput<P> | undefined => queryClient.getQueryData(current.queryKey),
  };
}

/** A bot's month, one part per kind it delivered, such as ["3 pages", "1 file"]. */
export function botCountParts({ counts }: BotDeliveries): string[] {
  const { page = 0, file = 0, ticket = 0, run = 0 } = counts;
  return [
    page ? plural(page, { one: "# page", other: "# pages" }) : null,
    file ? plural(file, { one: "# file", other: "# files" }) : null,
    ticket ? plural(ticket, { one: "# ticket", other: "# tickets" }) : null,
    run ? plural(run, { one: "# run", other: "# runs" }) : null,
  ].filter((part) => part !== null);
}

/** Where a delivery opens: the page, the file, or the board its ticket sits on. */
export function recentDestination(item: RecentDelivery): Href {
  switch (item.kind) {
    case "page":
      return { pathname: "/page", params: { pageId: item.id } };
    case "file":
      return { pathname: "/artifact", params: { artifactId: item.id } };
    case "ticket":
      return "/board";
  }
}

/** How a source of new contacts reads in a list. */
export function sourceKindLabel(kind: ContactSourceKind): string {
  switch (kind) {
    case "paid":
      return t`Paid ads`;
    case "organic_search":
      return t`Search`;
    case "organic_social":
      return t`Social`;
    case "email":
      return t`Email`;
    case "referral":
      return t`Referral`;
    case "direct":
      return t`Direct`;
    case "other":
      return t`Other`;
    case "manual":
      return t`Added by hand`;
    case "integration":
      return t`From an app`;
    case "unknown":
      return t`Unknown`;
  }
}
