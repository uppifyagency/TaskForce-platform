import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import type {
  BotDeliveries,
  DeliveryKind,
  DeliveryTotal,
  MarketingSummary,
  RecentDelivery,
} from "@rakazo/contracts";
import { monthLabel, pickableMonths } from "@rakazo/contracts";
import { BotAvatar, Button, buttonVariants, OptionSelect, SectionHeading } from "@rakazo/ui-web";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ChevronLeft, FileText, ListChecks, Paperclip } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { WindowChrome } from "../../../components/WindowChrome";
import { formatRelativeTime } from "../../../lib/locale/relative-time";
import { pageInChatPath } from "../../../lib/pages/page-path";
import { useSpaceQueries } from "../../../lib/query/query";
import { errorText } from "../../../lib/query/user-error";
import { MarketingSources } from "./MarketingSources";

/** The person's marketing apps and what the Space's bots delivered in a month. */
export function MarketingPage() {
  const { t, i18n } = useLingui();
  const navigate = useNavigate();
  const queries = useSpaceQueries();
  const [month, setMonth] = useState<string>();
  const summaryQuery = useQuery({
    ...queries.marketing.summary.queryOptions({ input: month ? { month } : {} }),
    placeholderData: keepPreviousData,
  });
  const summary = summaryQuery.data;
  const error = summaryQuery.error ? errorText(summaryQuery.error) : "";
  const pagePath = summary?.page ? pageInChatPath(summary.page) : null;

  return (
    <div className="flex h-full min-w-0 flex-col overflow-hidden bg-background text-foreground">
      <WindowChrome />
      <header className="flex items-center gap-3 border-b px-4 py-3">
        <Link
          to="/app"
          className={buttonVariants({ variant: "ghost", size: "icon" })}
          aria-label={t`Back`}
        >
          <ChevronLeft />
        </Link>
        <h1 className="flex-1 font-medium">
          <Trans>Marketing</Trans>
        </h1>
        {summary ? (
          <OptionSelect
            data-testid="marketing-month"
            aria-label={t`Month`}
            size="sm"
            className="w-44"
            value={summary.month}
            options={pickableMonths(summary.currentMonth).map((value) => ({
              value,
              label: monthLabel(value, i18n.locale || "en"),
            }))}
            onValueChange={setMonth}
          />
        ) : null}
      </header>
      {error ? (
        <p role="alert" className="px-4 py-2 text-body text-destructive">
          {error}
        </p>
      ) : null}
      <main className="min-h-0 min-w-0 flex-1 overflow-auto">
        {summary ? (
          <div className="mx-auto flex max-w-3xl flex-col gap-8 p-4 sm:p-6">
            {pagePath && summary.page ? (
              <Button
                data-testid="marketing-page"
                variant="outline"
                className="self-start"
                onClick={() => navigate(pagePath)}
              >
                <FileText />
                {summary.page.title}
              </Button>
            ) : null}
            <MarketingSources month={month} />
            <Deliveries
              summary={summary}
              onOpen={(path) => navigate(path)}
              monthName={monthLabel(summary.month, i18n.locale || "en")}
            />
          </div>
        ) : null}
      </main>
    </div>
  );
}

function Deliveries({
  summary,
  monthName,
  onOpen,
}: {
  summary: MarketingSummary;
  monthName: string;
  onOpen: (path: string) => void;
}) {
  const { t } = useLingui();
  const { totals, bots, recent } = summary.deliveries;
  if (totals.every((total) => total.count === 0))
    return (
      <p data-testid="marketing-empty" className="text-body text-muted-foreground">
        {t`Nothing delivered in ${monthName}`}
      </p>
    );
  const botsById = new Map(bots.map((bot) => [bot.botId, bot]));
  return (
    <>
      <dl data-testid="marketing-totals" className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {totals.map((total) => (
          <Figure key={total.kind} total={total} />
        ))}
      </dl>
      <section className="flex flex-col gap-2">
        <SectionHeading as="h2">
          <Trans>Bots</Trans>
        </SectionHeading>
        <ul className="flex flex-col">
          {bots.map((bot) => (
            <li key={bot.botId}>
              <Button
                data-testid={`marketing-bot-${bot.botId}`}
                variant="ghost"
                className="h-auto w-full justify-start gap-3 px-2 py-2 text-left font-normal"
                onClick={() => onOpen(`/app/${bot.botId}`)}
              >
                <BotAvatar
                  avatarSet={bot.avatarSet}
                  color={bot.color}
                  identity={bot.botId}
                  size={28}
                />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate">{bot.name}</span>
                  {bot.role ? (
                    <span className="truncate text-label text-muted-foreground">{bot.role}</span>
                  ) : null}
                </span>
                <span className="flex shrink-0 gap-3 text-label text-muted-foreground">
                  <BotCounts bot={bot} />
                </span>
              </Button>
            </li>
          ))}
        </ul>
      </section>
      {recent.length > 0 ? (
        <section className="flex flex-col gap-2">
          <SectionHeading as="h2">
            <Trans>Recent</Trans>
          </SectionHeading>
          <ul className="flex flex-col">
            {recent.map((item) => (
              <li key={`${item.kind}:${item.id}:${item.at}`}>
                <RecentRow item={item} botName={botsById.get(item.botId)?.name} onOpen={onOpen} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}

function useKindLabels(): Record<DeliveryKind, string> {
  const { t } = useLingui();
  return { page: t`Pages`, file: t`Files`, ticket: t`Tickets done`, run: t`Runs` };
}

function Figure({ total }: { total: DeliveryTotal }) {
  const { t } = useLingui();
  const labels = useKindLabels();
  const previous = total.previous;
  return (
    <div
      data-testid={`marketing-total-${total.kind}`}
      className="flex flex-col gap-1 rounded-lg border bg-card p-4"
    >
      <dt className="text-label text-muted-foreground">{labels[total.kind]}</dt>
      <dd className="text-heading3 font-medium tabular-nums">{total.count}</dd>
      <dd className="text-label text-muted-foreground tabular-nums">
        {t`${previous} the month before`}
      </dd>
    </div>
  );
}

function BotCounts({ bot }: { bot: BotDeliveries }) {
  const { page = 0, file = 0, ticket = 0, run = 0 } = bot.counts;
  const parts = [
    page ? plural(page, { one: "# page", other: "# pages" }) : null,
    file ? plural(file, { one: "# file", other: "# files" }) : null,
    ticket ? plural(ticket, { one: "# ticket", other: "# tickets" }) : null,
    run ? plural(run, { one: "# run", other: "# runs" }) : null,
  ];
  return parts.map((part) => (part ? <span key={part}>{part}</span> : null));
}

function recentPath(item: RecentDelivery): string | null {
  switch (item.kind) {
    case "page":
      return pageInChatPath(item);
    case "file":
      return `/app/artifacts/${encodeURIComponent(item.id)}`;
    case "ticket":
      return "/app/board";
  }
}

const RECENT_ICONS = { page: FileText, file: Paperclip, ticket: ListChecks } as const;

function RecentRow({
  item,
  botName,
  onOpen,
}: {
  item: RecentDelivery;
  botName: string | undefined;
  onOpen: (path: string) => void;
}) {
  const path = recentPath(item);
  const Icon = RECENT_ICONS[item.kind];
  return (
    <Button
      data-testid={`marketing-recent-${item.kind}-${item.id}`}
      variant="ghost"
      disabled={!path}
      className="h-auto w-full justify-start gap-3 px-2 py-2 text-left font-normal"
      onClick={() => path && onOpen(path)}
    >
      <Icon className="size-4 shrink-0 text-muted-foreground" strokeWidth={1.75} />
      <span className="min-w-0 flex-1 truncate">{item.title}</span>
      {botName ? (
        <span className="shrink-0 text-label text-muted-foreground">{botName}</span>
      ) : null}
      <span className="w-16 shrink-0 text-end text-label text-muted-foreground">
        {formatRelativeTime(item.at)}
      </span>
    </Button>
  );
}
