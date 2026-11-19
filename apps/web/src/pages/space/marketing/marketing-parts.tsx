import { Trans } from "@lingui/react/macro";
import type { MarketingApp } from "@rakazo/contracts";
import { Badge, cn, SectionHeading } from "@rakazo/ui-web";
import type { ReactNode } from "react";

/** The mark every block carries while its figures are an example. */
export function ExampleBadge() {
  return (
    <Badge data-testid="marketing-example-badge" className="bg-warning/15 text-warning">
      <Trans>Example</Trans>
    </Badge>
  );
}

/** A dashboard block: its heading, marked when the figures are an example. */
export function MarketingBlock({
  id,
  title,
  example,
  children,
}: {
  id: string;
  title: ReactNode;
  example: boolean;
  children: ReactNode;
}) {
  return (
    <section data-testid={`marketing-${id}`} className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <SectionHeading as="h2">{title}</SectionHeading>
        {example ? <ExampleBadge /> : null}
      </div>
      {children}
    </section>
  );
}

/** One figure with a line under it, such as the month before; a null value was not measured. */
export function Tile({
  label,
  value,
  detail,
  id,
}: {
  label: ReactNode;
  value: string | null;
  detail?: ReactNode;
  id: string;
}) {
  return (
    <div
      data-testid={`marketing-tile-${id}`}
      className="flex min-w-0 flex-col gap-1 rounded-lg border bg-card p-4"
    >
      <dt className="truncate text-label text-muted-foreground">{label}</dt>
      <dd className="truncate text-heading3 font-medium tabular-nums">
        {value ?? <NotMeasured />}
      </dd>
      {detail !== undefined ? (
        <dd className="text-label text-muted-foreground tabular-nums">{detail}</dd>
      ) : null}
    </div>
  );
}

/** "12 the month before", or not measured. */
export function MonthBefore({ value }: { value: string | null }) {
  return value === null ? <NotMeasured /> : <Trans>{value} the month before</Trans>;
}

export function TileGrid({ children, className }: { children: ReactNode; className?: string }) {
  return <dl className={cn("grid grid-cols-2 gap-3 sm:grid-cols-3", className)}>{children}</dl>;
}

export function NotMeasured() {
  return (
    <span data-testid="marketing-not-measured" className="text-muted-foreground">
      <Trans>Not measured</Trans>
    </span>
  );
}

/** An app named in the figures, by its catalog name and logo when the catalog has it. */
export function AppName({ app, apps }: { app: string | null; apps: MarketingApp[] }) {
  const entry = app ? apps.find((item) => item.app === app) : undefined;
  if (!entry) return null;
  return (
    <span className="flex min-w-0 items-center gap-1.5 text-label text-muted-foreground">
      {entry.logo ? (
        <img src={entry.logo} alt="" className="size-4 shrink-0 rounded-sm object-contain" />
      ) : null}
      <span className="truncate">{entry.name}</span>
    </span>
  );
}

/** A table that scrolls sideways inside itself on a narrow screen, never the page. */
export function FigureTable({ children, label }: { children: ReactNode; label: string }) {
  return (
    <div className="overflow-x-auto rounded-lg border">
      <table aria-label={label} className="w-full min-w-[34rem] text-body tabular-nums">
        {children}
      </table>
    </div>
  );
}
