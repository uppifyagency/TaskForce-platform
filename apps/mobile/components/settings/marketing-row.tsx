import { useLingui } from "@lingui/react/macro";
import { router } from "expo-router";
import type { ReactNode } from "react";
import { rpcQuery } from "../../lib/query/query";
import { useScreenQuery } from "../../lib/query/screen-query";
import { openFromSettingsSheet } from "../../lib/settings/settings-sheet";
import { SettingsRow } from "./settings-group";

/** Opens the Space's marketing page; absent until a bot has made one. */
export function MarketingRow({
  disabled = false,
  leading,
}: {
  disabled?: boolean;
  leading?: ReactNode;
}) {
  const { t } = useLingui();
  // A failed read leaves the row out, as before any page exists.
  const page = useScreenQuery(rpcQuery("pages/slot", { slot: "marketing" })).data;
  if (!page) return null;
  return (
    <SettingsRow
      accessibilityRole="button"
      chevron="right"
      disabled={disabled}
      leading={leading}
      onPress={() =>
        openFromSettingsSheet(router, { pathname: "/page", params: { pageId: page.id } })
      }
      title={t`Marketing`}
    />
  );
}
