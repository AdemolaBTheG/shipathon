import { trackLifecycleEvent } from "@/services/lifecycle-events";
import { getAnalyticsLinkSource } from "@/lib/discovery-analytics";
import * as Burnt from "burnt";
import * as Linking from "expo-linking";
import { SymbolView } from "expo-symbols";
import { PressableScale } from "pressto";
import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, Text, View } from "react-native";

import { colors, theme } from "@/constants/theme";
import { getGameSource } from "@/lib/game-source";
import { appHaptics } from "@/lib/haptics";

export function GameSourceRow({ gameId, sourceUrl, compact = false }: { gameId: number; sourceUrl: string | null; compact?: boolean }) {
  const { t } = useTranslation();
  const opening = useRef(false);
  const source = getGameSource(sourceUrl);
  if (!source) return null;

  const label = t("Saved from {{source}}", { source: source.label });

  async function openOriginal() {
    if (!source || opening.current) return;
    opening.current = true;
    appHaptics.navigate();
    try {
      await Linking.openURL(source.url);
      trackLifecycleEvent("game_original_opened", { game_id: gameId, link_source: getAnalyticsLinkSource(source.url) });
    } catch {
      trackLifecycleEvent("game_original_open_failed", { game_id: gameId, link_source: getAnalyticsLinkSource(source.url) });
      appHaptics.error();
      Burnt.toast({ preset: "error", title: t("Unable to open link") });
    } finally {
      opening.current = false;
    }
  }

  return (
    <PressableScale
      accessibilityHint={t("Opens the original post in its app or browser")}
      accessibilityLabel={`${label}. ${t("Open original post")}`}
      accessibilityRole="link"
      onPress={openOriginal}
      style={[styles.row, compact && { marginTop: 8, minHeight: 44, padding: 8, backgroundColor: "transparent" }]}
    >
      <SymbolView
        name={{ ios: "link", android: "link" }}
        size={22}
        tintColor={colors.textMuted}
      />
      <View style={styles.copy}>
        <Text style={styles.label}>{label}</Text>
        <Text style={styles.action}>{t("Open original post")}</Text>
      </View>
      <SymbolView
        name={{ ios: "arrow.up.right", android: "open_in_new" }}
        size={16}
        tintColor={colors.textMuted}
      />
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  row: {
    alignItems: "center",
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderCurve: "continuous",
    borderRadius: theme.radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    gap: theme.spacing.md,
    marginTop: theme.spacing.lg,
    minHeight: 76,
    padding: theme.spacing.md,
  },
  copy: { flex: 1, gap: theme.spacing.xs, minWidth: 0 },
  label: {
    color: colors.text,
    fontSize: theme.size.lg,
    fontWeight: "600",
    lineHeight: 22,
  },
  action: {
    color: colors.textMuted,
    fontSize: theme.size.md,
    lineHeight: 20,
  },
});
