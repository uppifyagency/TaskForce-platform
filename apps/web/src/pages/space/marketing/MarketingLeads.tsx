import { Trans, useLingui } from "@lingui/react/macro";
import type { ContactSourceKind, MarketingApp, MarketingMetrics } from "@rakazo/contracts";
import { formatCount } from "@rakazo/contracts";
import { useMemo } from "react";
import { DailyChart } from "./DailyChart";
import {
  AppName,
  MarketingBlock,
  MonthBefore,
  NotMeasured,
  Tile,
  TileGrid,
} from "./marketing-parts";

type Contacts = NonNullable<MarketingMetrics["contacts"]>;

export function useSourceKindLabels(): Record<ContactSourceKind, string> {
  const { t } = useLingui();
  return {
    paid: t`Paid ads`,
    organic_search: t`Search`,
    organic_social: t`Social`,
    email: t`Email`,
    referral: t`Referral`,
    direct: t`Direct`,
    other: t`Other`,
    manual: t`Added by hand`,
    integration: t`From an app`,
    unknown: t`Unknown`,
  };
}

/** New contacts this month: beside the month before, per day and per source. */
export function MarketingLeads({
  contacts,
  apps,
  example,
}: {
  contacts: Contacts;
  apps: MarketingApp[];
  example: boolean;
}) {
  const { t, i18n } = useLingui();
  const locale = i18n.locale || "en";
  const kinds = useSourceKindLabels();
  const count = (value: number | null) => (value === null ? null : formatCount(value, locale));
  const points = useMemo(
    () => contacts.days.map((day) => ({ day: day.day, value: day.contacts })),
    [contacts.days],
  );
  const sources = [...contacts.sources].sort((a, b) => b.contacts - a.contacts);
  const most = Math.max(1, ...sources.map((row) => row.contacts));
  return (
    <MarketingBlock id="leads" title={<Trans>Leads</Trans>} example={example}>
      <TileGrid className="sm:grid-cols-2">
        <Tile
          id="new-contacts"
          label={<Trans>New contacts</Trans>}
          value={count(contacts.added)}
          detail={<MonthBefore value={count(contacts.previousAdded)} />}
        />
      </TileGrid>
      {points.length > 0 ? <DailyChart points={points} label={t`New contacts per day`} /> : null}
      {sources.length > 0 ? (
        <ul aria-label={t`Sources`} className="flex flex-col">
          {sources.map((row) => (
            <li
              key={`${row.kind}:${row.app ?? ""}:${row.campaign ?? ""}`}
              className="flex items-center gap-3 border-b py-2 text-body last:border-b-0"
            >
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate">{row.campaign ?? kinds[row.kind]}</span>
                {row.campaign ? (
                  <span className="truncate text-label text-muted-foreground">
                    {kinds[row.kind]}
                  </span>
                ) : null}
                <AppName app={row.app} apps={apps} />
              </span>
              <span className="hidden h-1.5 w-32 shrink-0 overflow-hidden rounded-full bg-muted sm:block">
                <span
                  className="block h-full rounded-full bg-foreground/60"
                  style={{ width: `${(row.contacts / most) * 100}%` }}
                />
              </span>
              <span className="w-12 shrink-0 text-end tabular-nums">
                {formatCount(row.contacts, locale)}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </MarketingBlock>
  );
}

/** The CRM's contacts: all of them, and how many the month added. */
export function MarketingCrm({
  contacts,
  monthName,
  example,
}: {
  contacts: Contacts;
  monthName: string;
  example: boolean;
}) {
  const { t, i18n } = useLingui();
  const locale = i18n.locale || "en";
  const added = contacts.added === null ? null : formatCount(contacts.added, locale);
  return (
    <MarketingBlock id="crm" title={<Trans>CRM</Trans>} example={example}>
      <TileGrid className="sm:grid-cols-2">
        <Tile
          id="contacts"
          label={<Trans>Contacts</Trans>}
          value={contacts.total === null ? null : formatCount(contacts.total, locale)}
          detail={added === null ? <NotMeasured /> : t`${added} added in ${monthName}`}
        />
      </TileGrid>
    </MarketingBlock>
  );
}
