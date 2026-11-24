import { useLingui } from "@lingui/react/macro";
import type { CompanyInput, CompanyOnboarding, ConfirmCompanyInput } from "@rakazo/contracts";
import {
  COMPANY_DESCRIPTION_MAX,
  COMPANY_DESCRIPTION_MIN,
  COMPANY_WEBSITE_MAX,
} from "@rakazo/contracts";
import { isRetryableError } from "@rakazo/core";
import { companyStep } from "@rakazo/core/company";
import { useIsFocused, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  BackHandler,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { NativeActionButton } from "../components/native/native-action-button";
import { CompanyReview, ErrorLine } from "../components/onboarding/company-review";
import { SettingsGroup } from "../components/settings/settings-group";
import { LoadFailure } from "../components/ui/load-failure";
import { useSpaceChanges } from "../lib/api/roster-signals";
import { errorText } from "../lib/api/user-error";
import { getActiveUiLocale } from "../lib/i18n/i18n";
import { native, useThemedStyles } from "../lib/native/native";
import { useScreenHeader } from "../lib/navigation/screen-header";
import { setCompanyStepShown } from "../lib/onboarding/company-step";
import { rpcQuery, useSave } from "../lib/query/query";
import { useScreenQuery } from "../lib/query/screen-query";

/** A new account describes its company, reviews the proposed team, and lands on the Chief. */
export default function CompanyScreen() {
  const { t } = useLingui();
  const router = useRouter();
  const styles = useThemedStyles(createStyles);
  const read = rpcQuery("onboarding/company");
  const query = useScreenQuery(read);
  useSpaceChanges("company", query.refetch, useIsFocused());
  const refused = query.isError && !isRetryableError(query.error);
  const step = companyStep(query.data, refused);
  const stale = [read.queryKey];
  const openChief = (botId: string) => router.replace({ pathname: "/thread", params: { botId } });
  const analyze = useSave<Omit<CompanyInput, "language">, CompanyOnboarding>({
    save: (input, send) =>
      send("onboarding/analyzeCompany", { ...input, language: getActiveUiLocale() }),
    stale,
  });
  const confirm = useSave<ConfirmCompanyInput, CompanyOnboarding>({
    save: (input, send) => send("onboarding/confirmCompany", input),
    stale,
    // A proposal replaced meanwhile is refused: show the one on record.
    onFailed: () => void query.refetch(),
  });
  const handOver = useSave<void, { botId: string | null }>({
    save: (_, send) => send("onboarding/firstBot", { afterCompanyStep: true }),
    closesScreen: true,
    onSaved: ({ botId }) => (botId ? openChief(botId) : router.back()),
  });

  useEffect(() => {
    setCompanyStepShown(true);
    return () => setCompanyStepShown(false);
  }, []);
  // Skip is the way out; back would land on an empty inbox that opens this again.
  useEffect(() => {
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => true);
    return () => subscription.remove();
  }, []);
  useEffect(() => {
    if (step.kind === "handOver") handOver.run();
    if (step.kind === "done") openChief(step.chiefBotId);
  }, [step.kind]);
  useScreenHeader({ title: step.kind === "review" ? t`Your team` : t`Your company` });

  const skip = () => handOver.run();
  const body = () => {
    if (query.isError && !query.data && !refused)
      return <LoadFailure message={errorText(query.error)} onRetry={() => void query.refetch()} />;
    if (handOver.error) return <LoadFailure message={errorText(handOver.error)} onRetry={skip} />;
    switch (step.kind) {
      case "wait":
      case "handOver":
      case "done":
        return <ActivityIndicator accessibilityLabel={t`Loading…`} />;
      case "form":
        return (
          <CompanyForm
            error={
              analyze.error
                ? errorText(analyze.error)
                : step.submitted
                  ? t`Could not read your company. Try again.`
                  : null
            }
            initial={step.submitted}
            onSkip={skip}
            onSubmit={analyze.run}
            pending={analyze.pending}
            skipping={handOver.pending}
          />
        );
      case "reading":
        return (
          <View style={styles.actions}>
            <View style={styles.reading}>
              <ActivityIndicator />
              <Text style={styles.readingLabel}>{t`Reading your website`}</Text>
            </View>
            <NativeActionButton
              busy={handOver.pending}
              label={t`Skip`}
              onPress={skip}
              prominence="plain"
            />
          </View>
        );
      case "review":
        return (
          <CompanyReview
            error={confirm.error ? errorText(confirm.error) : null}
            key={step.proposed.analysisId}
            onConfirm={(draft) => confirm.run({ analysisId: step.proposed.analysisId, draft })}
            onSkip={skip}
            pending={confirm.pending || handOver.pending}
            proposed={step.proposed}
          />
        );
      case "retryTeam":
        return (
          <View style={styles.actions}>
            <ErrorLine
              message={confirm.error ? errorText(confirm.error) : t`Could not create your team.`}
            />
            <NativeActionButton
              busy={confirm.pending}
              label={t`Try again`}
              onPress={() => confirm.run({ analysisId: step.analysisId, draft: step.draft })}
            />
          </View>
        );
      default:
        return step satisfies never;
    }
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      style={styles.screen}
    >
      <ScrollView
        contentContainerStyle={styles.content}
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
      >
        {body()}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function CompanyForm(props: {
  initial?: { websiteUrl: string; description: string };
  error: string | null;
  pending: boolean;
  skipping: boolean;
  onSubmit: (input: { websiteUrl: string; description: string }) => void;
  onSkip: () => void;
}) {
  const { t } = useLingui();
  const styles = useThemedStyles(createStyles);
  const [websiteUrl, setWebsiteUrl] = useState(props.initial?.websiteUrl ?? "");
  const [description, setDescription] = useState(props.initial?.description ?? "");
  const input = { websiteUrl: websiteUrl.trim(), description: description.trim() };
  const ready = input.websiteUrl.length > 0 && input.description.length >= COMPANY_DESCRIPTION_MIN;
  return (
    <>
      <SettingsGroup label={t`Website`}>
        <TextInput
          accessibilityLabel={t`Website`}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          maxLength={COMPANY_WEBSITE_MAX}
          onChangeText={setWebsiteUrl}
          style={styles.input}
          textContentType="URL"
          value={websiteUrl}
        />
      </SettingsGroup>
      <SettingsGroup label={t`What does it do?`}>
        <TextInput
          accessibilityLabel={t`What does it do?`}
          maxLength={COMPANY_DESCRIPTION_MAX}
          multiline
          onChangeText={setDescription}
          style={[styles.input, styles.multiline]}
          textAlignVertical="top"
          value={description}
        />
      </SettingsGroup>
      <View style={styles.actions}>
        <ErrorLine message={props.error} />
        <NativeActionButton
          busy={props.pending}
          disabled={!ready}
          label={t`Continue`}
          onPress={() => props.onSubmit(input)}
        />
        <NativeActionButton
          busy={props.skipping}
          label={t`Skip`}
          onPress={props.onSkip}
          prominence="plain"
        />
      </View>
    </>
  );
}

function createStyles() {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: native.groupedPage },
    content: { paddingHorizontal: 16, paddingTop: 16, paddingBottom: 32, gap: 28 },
    input: {
      minHeight: 48,
      paddingHorizontal: 16,
      paddingVertical: 12,
      color: native.label,
      fontSize: 16,
    },
    multiline: { minHeight: 120 },
    actions: { gap: 8 },
    reading: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 8 },
    readingLabel: { color: native.secondaryLabel, fontSize: 16 },
  });
}
