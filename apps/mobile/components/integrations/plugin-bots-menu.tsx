import { MenuView } from "@expo/ui/community/menu";
import { useLingui } from "@lingui/react/macro";
import type { McpAgentAccess } from "@rakazo/contracts";
import { StyleSheet, Text, View } from "react-native";
import { native, useResolvedAppearance, useThemedStyles } from "../../lib/native/native";
import { NativeSymbol } from "../native/native-symbol";

/** Which bots get a plugin's connectors: all of them, or the ones checked in the native menu. */
export function PluginBotsMenu({
  bots,
  access,
  disabled,
  onChange,
}: {
  bots: Array<{ id: string; name: string }>;
  access: McpAgentAccess;
  disabled: boolean;
  onChange: (next: McpAgentAccess) => void;
}) {
  const { t } = useLingui();
  const colorScheme = useResolvedAppearance();
  const styles = useThemedStyles(createStyles);
  const chosen = access.allBots ? bots.map((bot) => bot.id) : access.botIds;
  const summary = access.allBots
    ? t`All bots`
    : chosen.length
      ? bots
          .filter((bot) => chosen.includes(bot.id))
          .map((bot) => bot.name)
          .join(", ")
      : t`No bots`;
  const toggle = (botId: string) =>
    onChange({
      allBots: false,
      botIds: chosen.includes(botId) ? chosen.filter((id) => id !== botId) : [...chosen, botId],
    });
  return (
    <View pointerEvents={disabled ? "none" : "auto"} style={styles.shrink}>
      <MenuView
        actions={[
          {
            id: "all",
            title: t`All bots`,
            state: access.allBots ? "on" : "off",
            attributes: { disabled },
          },
          {
            id: "bots",
            title: "",
            displayInline: true,
            subactions: bots.map((bot) => ({
              id: `bot:${bot.id}`,
              title: bot.name,
              state: chosen.includes(bot.id) ? ("on" as const) : ("off" as const),
              attributes: { disabled },
            })),
          },
        ]}
        colorScheme={colorScheme}
        onPressAction={(event) => {
          const id = event.nativeEvent.event;
          if (disabled) return;
          if (id === "all") onChange({ ...access, allBots: !access.allBots });
          else if (id.startsWith("bot:")) toggle(id.slice("bot:".length));
        }}
        title={t`Bots`}
      >
        <View
          accessible
          accessibilityLabel={t`Bots`}
          accessibilityRole="button"
          accessibilityState={{ disabled }}
          accessibilityValue={{ text: summary }}
          style={styles.trigger}
        >
          <Text numberOfLines={1} style={styles.value}>
            {summary}
          </Text>
          <NativeSymbol
            android="chevron-expand"
            color={native.tertiaryLabel}
            ios="chevron.up.chevron.down"
            size={13}
          />
        </View>
      </MenuView>
    </View>
  );
}

function createStyles() {
  return StyleSheet.create({
    shrink: { flexShrink: 1 },
    trigger: { flexDirection: "row", alignItems: "center", gap: 4, minHeight: 32 },
    value: { flexShrink: 1, color: native.secondaryLabel, fontSize: 15 },
  });
}
