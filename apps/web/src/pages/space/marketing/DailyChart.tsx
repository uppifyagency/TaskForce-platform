import { useLingui } from "@lingui/react/macro";
import { useEffect, useRef, useState } from "react";
import { importChunk } from "../../../lib/platform/preload-recovery";

export interface DailyPoint {
  day: string;
  /** Null is a day not measured: it gets no bar, never a zero one. */
  value: number | null;
}

/** A bar per day, drawn with the shared plot builder loaded only when a chart shows. */
export function DailyChart({ points, label }: { points: DailyPoint[]; label: string }) {
  const { t } = useLingui();
  const ref = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const { buildPlotParts } = await importChunk(() => import("@rakazo/core/plot"));
        if (cancelled || !ref.current) return;
        const data = points.flatMap((point) =>
          point.value === null
            ? []
            : [{ day: new Date(`${point.day}T00:00:00Z`), value: point.value }],
        );
        const parts = buildPlotParts(
          {
            marginLeft: 48,
            x: { type: "utc", label: null },
            y: { label: null, grid: true },
            marks: [
              {
                type: "rectY",
                options: {
                  x: "day",
                  y: "value",
                  interval: "day",
                  fill: "currentColor",
                  inset: 1,
                  tip: true,
                },
              },
              { type: "ruleY", data: [0], options: {} },
            ],
          },
          data,
          document,
          { width: 720, height: 180 },
        );
        ref.current.replaceChildren(parts.plotted);
      } catch {
        if (!cancelled) setFailed(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [points]);
  if (failed)
    return <p className="text-label text-muted-foreground">{t`Could not render chart`}</p>;
  return (
    <figure aria-label={label} className="flex flex-col gap-1">
      <figcaption className="text-label text-muted-foreground">{label}</figcaption>
      <div
        ref={ref}
        className="overflow-hidden text-foreground/70 [contain:paint] [&_svg]:h-auto [&_svg]:max-w-full"
      />
    </figure>
  );
}
