import { useLingui } from "@lingui/react/macro";
import { Megaphone } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { settingsNavItemClass } from "./settings-nav";

/** Opens the Space's marketing section. */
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
  return (
    <button
      type="button"
      data-testid="settings-nav-marketing"
      disabled={disabled}
      onClick={() => leave(() => navigate("/app/marketing"))}
      className={settingsNavItemClass(false)}
    >
      <Megaphone className="size-4 shrink-0" strokeWidth={1.75} />
      <span className="whitespace-nowrap">{t`Marketing`}</span>
    </button>
  );
}
