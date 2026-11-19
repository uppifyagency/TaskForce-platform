import { Trans } from "@lingui/react/macro";
import type { ReactNode } from "react";
import { ExampleBadge } from "./marketing-parts";

/** Says the figures below are an example, with the apps to connect for real ones. */
export function MarketingExample({ children }: { children: ReactNode }) {
  return (
    <section
      data-testid="marketing-example"
      aria-labelledby="marketing-example-title"
      className="flex flex-col gap-3 rounded-xl border border-dashed border-warning bg-warning/5 p-4"
    >
      <div className="flex flex-col gap-1">
        <div className="flex items-center gap-2">
          <ExampleBadge />
          <h2 id="marketing-example-title" className="font-medium">
            <Trans>These are example figures, not your data</Trans>
          </h2>
        </div>
        <p className="text-body text-muted-foreground">
          <Trans>Connect your apps to see your own.</Trans>
        </p>
      </div>
      {children}
    </section>
  );
}
