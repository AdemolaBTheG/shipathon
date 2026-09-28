import { Image } from "expo-image";
import { Link } from "expo-router";
import { useTranslation } from "react-i18next";
import { StyleSheet, Text, useWindowDimensions, View } from "react-native";

import { GameCoverPlaceholder } from "@/components/game-cover-placeholder";
import { colors, theme } from "@/constants/theme";
import type { RecommendationGame } from "@/lib/game-recommendation";

export function RecommendationGameSummary({
  game,
  zoomCover = false,
}: {
  game: RecommendationGame;
  zoomCover?: boolean;
}) {
  const { t } = useTranslation();
  const { width } = useWindowDimensions();
  const coverStyle = StyleSheet.flatten([
    styles.cover,
    { width: Math.min(60, width * 0.14) },
  ]);
  const metadata = [
    game.releaseDate?.slice(0, 4),
    game.platforms.slice(0, 2).join(" / "),
  ]
    .filter(Boolean)
    .join(" · ");
  const cover = (
    <View collapsable={false} style={coverStyle}>
      {game.coverUrl ? (
        <Image
          accessibilityLabel={t("{{name}} cover", { name: game.name })}
          source={game.coverUrl}
          contentFit="cover"
          style={StyleSheet.absoluteFill}
        />
      ) : (
        <GameCoverPlaceholder
          gameName={game.name}
          style={StyleSheet.absoluteFill}
        />
      )}
    </View>
  );

  return (
    <View style={styles.row}>
      {zoomCover ? <Link.AppleZoom>{cover}</Link.AppleZoom> : cover}
      <View style={styles.copy}>
        <Text numberOfLines={2} style={styles.title}>
          {game.name}
        </Text>
        {metadata ? (
          <Text numberOfLines={2} style={styles.metadata}>
            {metadata}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: theme.spacing.md },
  cover: {
    aspectRatio: 2 / 3,
    borderRadius: theme.radius.sm,
    borderCurve: "continuous",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    overflow: "hidden",
  },
  copy: { flex: 1, gap: theme.spacing.xs },
  title: { color: colors.text, fontSize: theme.size.lg, fontWeight: "700" },
  metadata: {
    color: colors.textMuted,
    fontSize: theme.size.sm,
    lineHeight: 18,
  },
});
