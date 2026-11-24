import { useLingui } from "@lingui/react/macro";
import type { CompanyDraft } from "@rakazo/contracts";
import {
  BOT_NAME_MAX_LENGTH,
  COMPANY_NAME_MAX,
  COMPANY_PERSONALITY_MAX,
  COMPANY_SUMMARY_MAX,
} from "@rakazo/contracts";
import type { ProposedCompany } from "@rakazo/core/company";
import {
  addMember,
  canAddMember,
  canRemoveMember,
  nextRole,
  parseRoleId,
  readyDraft,
  removeMember,
  updateMember,
  updateProfile,
} from "@rakazo/core/company";
import { useState } from "react";
import { StyleSheet, Text, TextInput, View } from "react-native";
import { native, useMobileTokens, useThemedStyles } from "../../lib/native/native";
import { NativeActionButton } from "../native/native-action-button";
import { SettingsGroup, SettingsRow } from "../settings/settings-group";
import { MenuPicker } from "../ui/menu-picker";

export function ErrorLine({ message }: { message: string | null }) {
  const tokens = useMobileTokens();
  if (!message) return null;
  return (
    <Text accessibilityRole="alert" style={{ color: tokens.destructive, fontSize: 14 }}>
      {message}
    </Text>
  );
}

/** The proposed team and profile, edited on this screen until Create team sends them. */
export function CompanyReview(props: {
  proposed: ProposedCompany;
  pending: boolean;
  error: string | null;
  onConfirm: (draft: CompanyDraft) => void;
  onSkip: () => void;
}) {
  const { t } = useLingui();
  const styles = useThemedStyles(createStyles);
  const [draft, setDraft] = useState(props.proposed.draft);
  const ready = readyDraft(draft);
  const roles = props.proposed.roles.map((role) => ({ key: role.id, label: role.title }));
  const role = nextRole(draft, props.proposed.roles);
  return (
    <>
      {draft.team.map((member) => {
        const name = member.name;
        return (
          <SettingsGroup key={member.id} label={name}>
            <TextInput
              accessibilityLabel={t`Name`}
              maxLength={BOT_NAME_MAX_LENGTH}
              onChangeText={(value) => setDraft(updateMember(draft, member.id, { name: value }))}
              placeholder={t`Name`}
              placeholderTextColor={native.tertiaryLabel}
              style={styles.input}
              value={member.name}
            />
            <MenuPicker
              choices={roles}
              label={t`Role`}
              onChange={(key) => {
                const roleId = parseRoleId(key);
                if (roleId) setDraft(updateMember(draft, member.id, { roleId }));
              }}
              value={member.roleId}
            />
            <TextInput
              accessibilityLabel={t`Personality`}
              maxLength={COMPANY_PERSONALITY_MAX}
              onChangeText={(value) =>
                setDraft(updateMember(draft, member.id, { personality: value }))
              }
              placeholder={t`Personality`}
              placeholderTextColor={native.tertiaryLabel}
              style={styles.input}
              value={member.personality}
            />
            {canRemoveMember(draft) ? (
              <SettingsRow
                accessibilityRole="button"
                destructive
                onPress={() => setDraft(removeMember(draft, member.id))}
                title={t`Remove ${name}`}
              />
            ) : null}
          </SettingsGroup>
        );
      })}
      {canAddMember(draft) && role ? (
        <SettingsGroup>
          <SettingsRow
            accessibilityRole="button"
            onPress={() => setDraft(addMember(draft, role))}
            tinted
            title={t`Add teammate`}
          />
        </SettingsGroup>
      ) : null}
      <SettingsGroup label={draft.profile.name}>
        <TextInput
          accessibilityLabel={t`Company name`}
          maxLength={COMPANY_NAME_MAX}
          onChangeText={(value) => setDraft(updateProfile(draft, { name: value }))}
          placeholder={t`Company name`}
          placeholderTextColor={native.tertiaryLabel}
          style={styles.input}
          value={draft.profile.name}
        />
        <TextInput
          accessibilityLabel={t`About`}
          maxLength={COMPANY_SUMMARY_MAX}
          multiline
          onChangeText={(value) => setDraft(updateProfile(draft, { summary: value }))}
          placeholder={t`About`}
          placeholderTextColor={native.tertiaryLabel}
          style={[styles.input, styles.multiline]}
          textAlignVertical="top"
          value={draft.profile.summary}
        />
      </SettingsGroup>
      <View style={styles.actions}>
        <ErrorLine message={props.error} />
        <NativeActionButton
          busy={props.pending}
          disabled={!ready}
          label={t`Create team`}
          onPress={() => {
            if (ready) props.onConfirm(ready);
          }}
        />
        <NativeActionButton label={t`Skip`} onPress={props.onSkip} prominence="plain" />
      </View>
    </>
  );
}

function createStyles() {
  return StyleSheet.create({
    input: {
      minHeight: 48,
      paddingHorizontal: 16,
      paddingVertical: 12,
      color: native.label,
      fontSize: 16,
    },
    multiline: { minHeight: 120 },
    actions: { gap: 8 },
  });
}
