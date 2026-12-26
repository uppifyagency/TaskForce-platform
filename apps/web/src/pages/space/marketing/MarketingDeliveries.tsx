import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import type {
  BotDeliveries,
  DeliveryKind,
  DeliveryTotal,
  MarketingSummary,
  RecentDelivery,
} from "@rakazo/contracts";
import { BotAvatar, Button, SectionHeading } from "@rakazo/ui-web";
import { FileText, ListChecks, Paperclip } from "lucide-react";
import { formatRelativeTime } from "../../../lib/locale/relative-time";
import { pageInChatPath } from "../../../lib/pages/page-path";

/** What the Space's bots delivered in the month: totals, each bot, and the latest items. */
export function MarketingDeliveries({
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
  const botsById = new Map(bots.map((bot) => [bot.botId, bot]));
  return (
    <section data-testid="marketing-deliveries" className="flex flex-col gap-3">
      <SectionHeading as="h2">
        <Trans>Bot deliveries</Trans>
      </SectionHeading>
      {totals.every((total) => total.count === 0) ? (
        <p data-testid="marketing-empty" className="text-body text-muted-foreground">
          {t`Nothing delivered in ${monthName}`}
        </p>
      ) : (
        <>
          <dl data-testid="marketing-totals" className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {totals.map((total) => (
              <Figure key={total.kind} total={total} />
            ))}
          </dl>
          <section className="flex flex-col gap-2">
            <SectionHeading as="h3" variant="label">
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
                        <span className="truncate text-label text-muted-foreground">
                          {bot.role}
                        </span>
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
              <SectionHeading as="h3" variant="label">
                <Trans>Recent</Trans>
              </SectionHeading>
              <ul className="flex flex-col">
                {recent.map((item) => (
                  <li key={`${item.kind}:${item.id}:${item.at}`}>
                    <RecentRow
                      item={item}
                      botName={botsById.get(item.botId)?.name}
                      onOpen={onOpen}
                    />
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </>
      )}
    </section>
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
      return `/app/collections/${encodeURIComponent(item.collectionId)}`;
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
