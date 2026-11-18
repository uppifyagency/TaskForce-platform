import { Trans, useLingui } from "@lingui/react/macro";
import type { CompanyDraft, CompanyOnboarding, CompanyRoleListing } from "@rakazo/contracts";
import {
  BOT_NAME_MAX_LENGTH,
  COMPANY_DESCRIPTION_MAX,
  COMPANY_DESCRIPTION_MIN,
  COMPANY_NAME_MAX,
  COMPANY_PERSONALITY_MAX,
  COMPANY_SUMMARY_MAX,
  COMPANY_WEBSITE_MAX,
  CompanyDraftSchema,
} from "@rakazo/contracts";
import type { RoleId } from "@rakazo/core/company";
import {
  addMember,
  canAddMember,
  canRemoveMember,
  parseRoleId,
  readyDraft,
  removeMember,
  updateMember,
  updateProfile,
} from "@rakazo/core/company";
import { Button, Disclosure, Input, OptionSelect, Textarea } from "@rakazo/ui-web";
import { X } from "lucide-react";
import type { ReactNode } from "react";
import { useEffect, useId, useState } from "react";
import * as z from "zod";
import { LoadingState } from "../../components/ai/primitives";
import { PageLoading } from "../../components/PageLoading";
import { errorText } from "../../lib/query/user-error";
import { useCompanyOnboarding } from "./use-company-onboarding";

type Proposed = Extract<CompanyOnboarding, { status: "proposed" }>;

export function CompanyStep(props: {
  accountMenu: ReactNode;
  onSkip: () => void;
  onConfirmed: (chiefBotId: string) => void;
}) {
  const { i18n } = useLingui();
  const { onboarding, readFailed, analyze, confirm } = useCompanyOnboarding({
    onConfirmed: props.onConfirmed,
  });
  // An older server, or a Space that got bots meanwhile: today's first-bot step.
  const skip = readFailed || onboarding?.status === "not_offered";
  useEffect(() => {
    if (skip) props.onSkip();
  }, [skip]);

  const body = (): ReactNode => {
    if (!onboarding) return null;
    switch (onboarding.status) {
      case "not_offered":
      case "confirming":
      case "confirmed":
        return null;
      case "empty":
      case "failed":
        return (
          <CompanyForm
            initial={onboarding.status === "failed" ? onboarding : undefined}
            failed={onboarding.status === "failed"}
            pending={analyze.pending}
            error={analyze.error}
            onSubmit={(input) => analyze.run({ ...input, language: i18n.locale || "en" })}
            onSkip={props.onSkip}
          />
        );
      case "reading":
        return <Reading onSkip={props.onSkip} />;
      case "proposed":
        return (
          <CompanyReview
            key={onboarding.analysisId}
            proposed={onboarding}
            pending={confirm.pending}
            error={confirm.error}
            onConfirm={(draft) => confirm.run({ analysisId: onboarding.analysisId, draft })}
            onSkip={props.onSkip}
          />
        );
      case "confirm_failed":
        return (
          <ConfirmFailed
            pending={confirm.pending}
            error={confirm.error}
            onRetry={() =>
              confirm.run({ analysisId: onboarding.analysisId, draft: onboarding.draft })
            }
          />
        );
      default:
        return onboarding satisfies never;
    }
  };
  const content = body();
  if (!content) return <PageLoading />;
  return (
    <div className="min-h-full bg-background px-6 py-12" data-rakazo-surface="onboarding">
      {props.accountMenu}
      <div className="mx-auto w-full max-w-[560px]">{content}</div>
    </div>
  );
}

export function CompanyForm(props: {
  initial?: { websiteUrl: string; description: string };
  failed: boolean;
  pending: boolean;
  error: Error | null;
  onSubmit: (input: { websiteUrl: string; description: string }) => void;
  onSkip: () => void;
}) {
  const fieldId = useId();
  const [websiteUrl, setWebsiteUrl] = useState(props.initial?.websiteUrl ?? "");
  const [description, setDescription] = useState(props.initial?.description ?? "");
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        props.onSubmit({ websiteUrl: websiteUrl.trim(), description: description.trim() });
      }}
    >
      <h1 className="text-display font-medium text-foreground">
        <Trans>Your company</Trans>
      </h1>
      <label
        htmlFor={`${fieldId}-website`}
        className="mt-8 block text-body font-medium text-foreground"
      >
        <Trans>Website</Trans>
      </label>
      <Input
        id={`${fieldId}-website`}
        value={websiteUrl}
        onChange={(event) => setWebsiteUrl(event.target.value)}
        inputMode="url"
        autoComplete="url"
        required
        maxLength={COMPANY_WEBSITE_MAX}
        className="mt-2"
      />
      <label
        htmlFor={`${fieldId}-description`}
        className="mt-6 block text-body font-medium text-foreground"
      >
        <Trans>What does it do?</Trans>
      </label>
      <Textarea
        id={`${fieldId}-description`}
        value={description}
        onChange={(event) => setDescription(event.target.value)}
        required
        minLength={COMPANY_DESCRIPTION_MIN}
        maxLength={COMPANY_DESCRIPTION_MAX}
        rows={4}
        className="mt-2"
      />
      {props.failed || props.error ? (
        <p role="alert" className="mt-4 text-body-sm text-destructive">
          {props.error ? (
            errorText(props.error)
          ) : (
            <Trans>Could not read your company. Try again.</Trans>
          )}
        </p>
      ) : null}
      <div className="mt-8 flex gap-2">
        <Button type="submit" disabled={props.pending}>
          <Trans>Continue</Trans>
        </Button>
        <Button type="button" variant="ghost" onClick={props.onSkip}>
          <Trans>Skip</Trans>
        </Button>
      </div>
    </form>
  );
}

function Reading(props: { onSkip: () => void }) {
  const { t } = useLingui();
  return (
    <div className="flex flex-col items-start gap-8">
      <LoadingState label={t`Reading your website`} />
      <Button type="button" variant="ghost" onClick={props.onSkip}>
        <Trans>Skip</Trans>
      </Button>
    </div>
  );
}

/** The accepted team is final, so the only way on is to make it again. */
function ConfirmFailed(props: { pending: boolean; error: Error | null; onRetry: () => void }) {
  return (
    <div className="flex flex-col items-start gap-8">
      <p role="alert" className="text-body-sm text-destructive">
        {props.error ? errorText(props.error) : <Trans>Could not create your team.</Trans>}
      </p>
      <Button type="button" disabled={props.pending} onClick={props.onRetry}>
        <Trans>Try again</Trans>
      </Button>
    </div>
  );
}

const DRAFT_KEY = "rakazo.company-draft";
const StoredDraft = z.object({ analysisId: z.string(), draft: CompanyDraftSchema });

/** Unsent edits survive a reload of this tab; without storage the page simply starts over. */
function storedDraft(proposed: Proposed): CompanyDraft {
  try {
    const stored = StoredDraft.parse(JSON.parse(window.sessionStorage.getItem(DRAFT_KEY) ?? ""));
    if (stored.analysisId === proposed.analysisId) return stored.draft;
  } catch {
    // Nothing stored, storage blocked, or an edit confirm would refuse.
  }
  return proposed.draft;
}

function storeDraft(analysisId: string, draft: CompanyDraft) {
  try {
    window.sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ analysisId, draft }));
  } catch {
    // Storage full or blocked: the edits live on screen only.
  }
}

export function CompanyReview(props: {
  proposed: Proposed;
  pending: boolean;
  error: Error | null;
  onConfirm: (draft: CompanyDraft) => void;
  onSkip: () => void;
}) {
  const { t } = useLingui();
  const [draft, setDraft] = useState(() => storedDraft(props.proposed));
  useEffect(() => storeDraft(props.proposed.analysisId, draft), [draft]);
  const ready = readyDraft(draft);
  const roles = props.proposed.roles.map((role) => ({ value: role.id, label: role.title }));
  const nextRole = nextRoleFor(draft, props.proposed.roles);
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (ready) props.onConfirm(ready);
      }}
    >
      <h1 className="text-display font-medium text-foreground">
        <Trans>Your team</Trans>
      </h1>
      <ul className="mt-8 flex flex-col gap-3">
        {draft.team.map((member) => {
          const name = member.name;
          return (
            <li key={member.id} className="flex flex-col gap-2 rounded-lg border border-border p-3">
              <div className="flex items-center gap-2">
                <Input
                  aria-label={t`Name`}
                  value={member.name}
                  onChange={(event) =>
                    setDraft(updateMember(draft, member.id, { name: event.target.value }))
                  }
                  maxLength={BOT_NAME_MAX_LENGTH}
                  className="flex-1"
                />
                <OptionSelect
                  aria-label={t`Role`}
                  value={member.roleId}
                  options={roles}
                  onValueChange={(roleId) => setDraft(updateMember(draft, member.id, { roleId }))}
                  className="w-44"
                />
                {canRemoveMember(draft) ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={t`Remove ${name}`}
                    onClick={() => setDraft(removeMember(draft, member.id))}
                  >
                    <X aria-hidden="true" />
                  </Button>
                ) : null}
              </div>
              <Input
                aria-label={t`Personality`}
                placeholder={t`Personality`}
                value={member.personality}
                onChange={(event) =>
                  setDraft(updateMember(draft, member.id, { personality: event.target.value }))
                }
                maxLength={COMPANY_PERSONALITY_MAX}
              />
            </li>
          );
        })}
      </ul>
      {canAddMember(draft) && nextRole ? (
        <Button
          type="button"
          variant="outline"
          className="mt-3"
          onClick={() => setDraft(addMember(draft, nextRole))}
        >
          <Trans>Add teammate</Trans>
        </Button>
      ) : null}
      <Disclosure
        className="mt-8"
        summary={<span className="text-body font-medium">{draft.profile.name}</span>}
        contentClassName="mt-3 flex flex-col gap-2"
      >
        <Input
          aria-label={t`Company name`}
          value={draft.profile.name}
          onChange={(event) => setDraft(updateProfile(draft, { name: event.target.value }))}
          maxLength={COMPANY_NAME_MAX}
        />
        <Textarea
          aria-label={t`About`}
          value={draft.profile.summary}
          onChange={(event) => setDraft(updateProfile(draft, { summary: event.target.value }))}
          maxLength={COMPANY_SUMMARY_MAX}
          rows={5}
        />
      </Disclosure>
      {props.error ? (
        <p role="alert" className="mt-4 text-body-sm text-destructive">
          {errorText(props.error)}
        </p>
      ) : null}
      <div className="mt-8 flex gap-2">
        <Button type="submit" disabled={!ready || props.pending}>
          <Trans>Create team</Trans>
        </Button>
        <Button type="button" variant="ghost" onClick={props.onSkip}>
          <Trans>Skip</Trans>
        </Button>
      </div>
    </form>
  );
}

/** The first catalog role nobody has yet, else the first role. */
function nextRoleFor(
  draft: CompanyDraft,
  roles: readonly CompanyRoleListing[],
): RoleId | undefined {
  const taken = new Set(draft.team.map((member) => member.roleId));
  const role = roles.find((item) => !taken.has(item.id)) ?? roles[0];
  return role ? parseRoleId(role.id) : undefined;
}
