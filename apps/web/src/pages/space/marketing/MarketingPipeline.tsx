import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import type { DealStage, MarketingMetrics } from "@rakazo/contracts";
import { formatCount, formatMoney } from "@rakazo/contracts";
import { MarketingBlock, NotMeasured, Tile, TileGrid } from "./marketing-parts";

type Deals = NonNullable<MarketingMetrics["deals"]>;
type Outcome = Deals["period"][number]["outcome"];

/** Deals in each stage of each pipeline, and what the month created, won and lost. */
export function MarketingPipeline({ deals, example }: { deals: Deals; example: boolean }) {
  const { t, i18n } = useLingui();
  const locale = i18n.locale || "en";
  const outcomes: Record<Outcome, string> = { created: t`Created`, won: t`Won`, lost: t`Lost` };
  const money = (value: number | null, currency: string | null) =>
    value === null || currency === null
      ? null
      : formatMoney(value, currency, locale, { whole: true });
  const pipelines = new Map<string, DealStage[]>();
  for (const stage of [...deals.stages].sort((a, b) => a.position - b.position))
    pipelines.set(stage.pipelineId, [...(pipelines.get(stage.pipelineId) ?? []), stage]);
  return (
    <MarketingBlock id="pipeline" title={<Trans>Pipeline</Trans>} example={example}>
      <TileGrid>
        {deals.period.map((row) => (
          <Tile
            key={row.outcome}
            id={`deals-${row.outcome}`}
            label={outcomes[row.outcome]}
            value={formatCount(row.deals, locale)}
            detail={money(row.value, row.currency) ?? <NotMeasured />}
          />
        ))}
      </TileGrid>
      {[...pipelines.values()].map((stages) => (
        <Stages
          key={stages[0]?.pipelineId}
          stages={stages}
          money={money}
          multiple={pipelines.size > 1}
        />
      ))}
    </MarketingBlock>
  );
}

function Stages({
  stages,
  money,
  multiple,
}: {
  stages: DealStage[];
  money: (value: number | null, currency: string | null) => string | null;
  multiple: boolean;
}) {
  const most = Math.max(1, ...stages.map((stage) => stage.deals));
  return (
    <ul aria-label={stages[0]?.pipeline} className="flex flex-col">
      {multiple ? (
        <li className="pb-1 text-label text-muted-foreground">{stages[0]?.pipeline}</li>
      ) : null}
      {stages.map((stage) => (
        <li
          key={stage.stageId}
          data-testid={`marketing-stage-${stage.stageId}`}
          className="flex items-center gap-3 border-b py-2 text-body last:border-b-0"
        >
          <span className="min-w-0 flex-1 truncate">{stage.stage}</span>
          <span className="hidden h-1.5 w-32 shrink-0 overflow-hidden rounded-full bg-muted sm:block">
            <span
              className="block h-full rounded-full bg-foreground/60"
              style={{ width: `${(stage.deals / most) * 100}%` }}
            />
          </span>
          <span className="w-20 shrink-0 text-end text-label text-muted-foreground tabular-nums">
            {plural(stage.deals, { one: "# deal", other: "# deals" })}
          </span>
          <span className="w-24 shrink-0 text-end tabular-nums">
            {money(stage.value, stage.currency) ?? <NotMeasured />}
          </span>
        </li>
      ))}
    </ul>
  );
}
