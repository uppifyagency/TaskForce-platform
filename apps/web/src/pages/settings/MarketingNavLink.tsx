import { useLingui } from "@lingui/react/macro";
import { useQuery } from "@tanstack/react-query";
import { Megaphone } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { pageInChatPath } from "../../lib/pages/page-path";
import { useSpaceQueries } from "../../lib/query/query";
import { settingsNavItemClass } from "./settings-nav";

/** Opens the Space's marketing page over its chat; absent until a bot has made one. */
export function MarketingNavLink({
  disabled,
  leave,
}: {
  disabled: boolean;
  /** Leaves settings the way closing it does, then runs `next`. */
  leave: (next: () => void) => void;
}) {
  const { t } = useLingui();
  const navigate = useNavigate();
  const queries = useSpaceQueries();
  const page = useQuery(queries.pages.slot.queryOptions({ input: { slot: "marketing" } })).data;
  const path = page ? pageInChatPath(page) : null;
  if (!path) return null;
  return (
    <button
      type="button"
      data-testid="settings-nav-marketing"
      disabled={disabled}
      onClick={() => leave(() => navigate(path))}
      className={settingsNavItemClass(false)}
    >
      <Megaphone className="size-4 shrink-0" strokeWidth={1.75} />
      <span className="whitespace-nowrap">{t`Marketing`}</span>
    </button>
  );
}
