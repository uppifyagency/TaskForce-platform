import { Trans, useLingui } from "@lingui/react/macro";
import type { MarketingFigures, MarketingMetrics } from "@rakazo/contracts";
import { monthLabel, pickableMonths } from "@rakazo/contracts";
import { Button, buttonVariants, OptionSelect } from "@rakazo/ui-web";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ChevronLeft, FileText } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { WindowChrome } from "../../../components/WindowChrome";
import { pageInChatPath } from "../../../lib/pages/page-path";
import { useSpaceQueries } from "../../../lib/query/query";
import { errorText } from "../../../lib/query/user-error";
import { useEventListener } from "../../../lib/use-event-listener";
import { MarketingCampaigns } from "./MarketingCampaigns";
import { MarketingDeliveries } from "./MarketingDeliveries";
import { MarketingExample } from "./MarketingExample";
import { MarketingCrm, MarketingLeads } from "./MarketingLeads";
import { MarketingPipeline } from "./MarketingPipeline";
import { MarketingSources } from "./MarketingSources";
import { MarketingBlock, NotMeasured } from "./marketing-parts";

/** The person's marketing dashboard for a month, then what the Space's bots delivered in it. */
export function MarketingPage() {
  const { t, i18n } = useLingui();
  const navigate = useNavigate();
  const queries = useSpaceQueries();
  const [month, setMonth] = useState<string>();
  const input = month ? { month } : {};
  const summaryQuery = useQuery({
    ...queries.marketing.summary.queryOptions({ input }),
    placeholderData: keepPreviousData,
  });
  const figuresQuery = useQuery(
    queries.marketing.figures.queryOptions({ input, refetchOnWindowFocus: "always" }),
  );
  const appsQuery = useQuery(
    queries.marketing.metrics.queryOptions({ input: {}, refetchOnWindowFocus: "always" }),
  );
  // A popup can return focus without changing the visibility of this page.
  useEventListener(window, "focus", () => {
    void appsQuery.refetch({ cancelRefetch: false });
    void figuresQuery.refetch({ cancelRefetch: false });
  });
  const summary = summaryQuery.data;
  const figures = figuresQuery.data;
  const failure = summaryQuery.error ?? figuresQuery.error ?? appsQuery.error;
  const error = failure ? errorText(failure) : "";
  const pagePath = summary?.page ? pageInChatPath(summary.page) : null;
  const monthName = summary ? monthLabel(summary.month, i18n.locale || "en") : "";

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
          <div className="mx-auto flex max-w-3xl flex-col gap-10 p-4 sm:p-6">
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
            <Dashboard
              figures={figures?.month === summary.month ? figures : undefined}
              catalog={appsQuery.data}
              monthName={monthName}
              onConnected={() => {
                void appsQuery.refetch();
                void figuresQuery.refetch();
              }}
            />
            <MarketingDeliveries
              summary={summary}
              onOpen={(path) => navigate(path)}
              monthName={monthName}
            />
          </div>
        ) : null}
      </main>
    </div>
  );
}

function Dashboard({
  figures,
  monthName,
  catalog,
  onConnected,
}: {
  figures: MarketingFigures | undefined;
  catalog: MarketingMetrics | undefined;
  monthName: string;
  onConnected: () => void;
}) {
  const { example = false, examples } = figures ?? {};
  const ads = figures?.measuredAds ?? figures?.ads;
  const contacts = examples?.contacts ?? figures?.contacts;
  const deals = examples?.deals ?? figures?.deals;
  const adSources = figures?.adSources;
  const contactsExample = example || !!examples?.contacts;
  const dealsExample = example || !!examples?.deals;
  const apps = catalog?.apps ?? [];
  const sources = (
    <MarketingSources metrics={catalog} adSources={adSources} onConnected={onConnected} />
  );
  return (
    <>
      <MarketingExample example={example}>{sources}</MarketingExample>
      {ads && ads.totals.length > 0 ? (
        <MarketingCampaigns
          ads={ads}
          apps={apps}
          sources={catalog?.sources ?? []}
          example={example}
        />
      ) : adSources?.length ? (
        <MarketingBlock id="campaigns" title={<Trans>Campaigns</Trans>} example={false}>
          <NotMeasured />
        </MarketingBlock>
      ) : null}
      {contacts ? (
        <MarketingLeads contacts={contacts} apps={apps} example={contactsExample} />
      ) : null}
      {contacts ? (
        <MarketingCrm contacts={contacts} monthName={monthName} example={contactsExample} />
      ) : null}
      {deals ? <MarketingPipeline deals={deals} example={dealsExample} /> : null}
    </>
  );
}
