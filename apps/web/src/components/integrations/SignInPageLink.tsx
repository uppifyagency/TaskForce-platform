import { Trans } from "@lingui/react/macro";
import { cn } from "@rakazo/ui-web";

/** A link opens even when the browser blocked the sign-in window. */
export function SignInPageLink({ url, className }: { url: string; className?: string }) {
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className={cn(
        "mt-3 inline-block text-body-sm text-foreground underline underline-offset-2",
        className,
      )}
    >
      <Trans>Open sign-in page</Trans>
    </a>
  );
}
