import type Ionicons from "@react-native-vector-icons/ionicons";
import type { ComponentProps } from "react";
import { View } from "react-native";
import { native } from "../../lib/native/native";
import { NativeSymbol } from "../native/native-symbol";

type TemplateSymbol = { ios: string; android: ComponentProps<typeof Ionicons>["name"] };

const SYMBOLS: Record<string, TemplateSymbol> = {
  "morning-briefing": { ios: "sun.max", android: "sunny-outline" },
  "inbox-triage": { ios: "tray", android: "file-tray-outline" },
  "pr-reviewer": { ios: "arrow.triangle.pull", android: "git-pull-request-outline" },
  "topic-watch": { ios: "binoculars", android: "telescope-outline" },
  "social-media": { ios: "megaphone", android: "megaphone-outline" },
  designer: { ios: "paintpalette", android: "color-palette-outline" },
  "ads-manager": { ios: "scope", android: "locate-outline" },
  "email-marketer": { ios: "envelope", android: "mail-outline" },
  "web-builder": { ios: "globe", android: "globe-outline" },
  copywriter: { ios: "pencil.line", android: "create-outline" },
  "customer-care": { ios: "headphones", android: "headset-outline" },
  analyst: { ios: "chart.xyaxis.line", android: "analytics-outline" },
  sales: { ios: "briefcase", android: "briefcase-outline" },
};

/** The mark for bot templates as a whole. */
export const BOT_TEMPLATES_SYMBOL: TemplateSymbol = {
  ios: "square.grid.2x2",
  android: "grid-outline",
};

/** A template's mark in a rounded tile; unknown templates share the templates mark. */
export function BotTemplateIcon({ id, size = 32 }: { id?: string; size?: number }) {
  const symbol = (id && SYMBOLS[id]) || BOT_TEMPLATES_SYMBOL;
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{
        width: size,
        height: size,
        borderRadius: size * 0.3,
        borderCurve: "continuous",
        backgroundColor: native.fillPressed,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <NativeSymbol {...symbol} size={Math.round(size * 0.5)} color={native.label} />
    </View>
  );
}
