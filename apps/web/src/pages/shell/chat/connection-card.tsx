import { useLingui } from "@lingui/react/macro";
import { cn } from "@rakazo/ui-web";
import { BuiCard } from "../../../components/ai/primitives";
import { AppLogo } from "../../../components/integrations/AppLogo";

export function ConnectionCard({
  name,
  title,
  subtitle,
  logo,
  site,
  action,
  children,
  testId,
  className,
}: {
  name: string;
  title: string;
  subtitle: React.ReactNode;
  logo?: string | null;
  site?: string | null;
  action: React.ReactNode;
  children: React.ReactNode;
  testId?: string;
  className?: string;
}) {
  const { t } = useLingui();
  return (
    <BuiCard
      role="group"
      data-testid={testId}
      aria-label={t`${name} connection`}
      className={cn("w-[440px] min-w-0 max-w-full px-4 py-3.5", className)}
    >
      <div className="flex flex-wrap items-center gap-x-3.5 gap-y-2.5">
        <div className="flex min-w-[min(100%,12rem)] flex-1 items-center gap-3.5">
          <AppLogo name={name} logo={logo} site={site} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-body-lg font-medium text-foreground">{title}</span>
            {subtitle ? (
              <span className="block text-body-sm text-muted-foreground [overflow-wrap:anywhere]">
                {subtitle}
              </span>
            ) : null}
          </span>
        </div>
        {action ? <div className="ms-auto shrink-0">{action}</div> : null}
      </div>
      {children}
    </BuiCard>
  );
}
