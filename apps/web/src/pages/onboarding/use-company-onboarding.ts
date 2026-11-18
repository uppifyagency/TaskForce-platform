import type { CompanyInput, CompanyOnboarding, ConfirmCompanyInput } from "@rakazo/contracts";
import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { followStream } from "../../lib/query/follow-stream";
import { useSave, useSpaceQueries } from "../../lib/query/query";
import { rpc } from "../../lib/query/rpc";
import { isReadChangeKind, spaceChanged } from "../../lib/query/space-changes";

/** One read, the signal that reads it again, and the two saves. No timer. */
export function useCompanyOnboarding(options: { onConfirmed: (chiefBotId: string) => void }) {
  const queries = useSpaceQueries();
  const read = useQuery({
    ...queries.onboarding.company.queryOptions(),
    refetchOnWindowFocus: true,
  });
  const onboarding = read.data;
  const offered = onboarding !== undefined && onboarding.status !== "not_offered";
  // The shell owns the app's one live stream, and this page is outside it.
  useEffect(() => {
    if (!offered) return;
    return followStream(
      (signal) => rpc.notifications.subscribe(undefined, { signal }),
      (frame) => {
        if (isReadChangeKind(frame.type)) void spaceChanged(frame.type);
      },
    );
  }, [offered]);
  const stale = [queries.onboarding.company.key()];
  const analyze = useSave<CompanyInput, CompanyOnboarding>({
    save: (input, client) => client.onboarding.analyzeCompany(input),
    stale,
  });
  const confirm = useSave<ConfirmCompanyInput, CompanyOnboarding>({
    save: (input, client) => client.onboarding.confirmCompany(input),
    stale,
  });
  useEffect(() => {
    if (onboarding?.status === "confirmed") options.onConfirmed(onboarding.chiefBotId);
  }, [onboarding]);
  return { onboarding, readFailed: read.isError, analyze, confirm };
}
