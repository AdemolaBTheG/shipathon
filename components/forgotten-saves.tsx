import { useCallback, useState } from "react";
import { FlatList, Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { useQueries, useQuery } from "@tanstack/react-query";
import { Link, useFocusEffect } from "expo-router";
import { LinearGradient } from "expo-linear-gradient";
import { SymbolView } from "expo-symbols";
import { useTranslation } from "react-i18next";
import { getGame } from "@/lib/igdb";
import { getBacklog } from "@/db/repository";
import { homeQuickWinsBacklogQueryKey } from "@/hooks/use-quick-win-games";
import { RecommendationArtwork } from "@/components/game-recommendation-feature";
import { GameSourceRow } from "@/components/game-source-row";
import { colors, theme } from "@/constants/theme";
import { appHaptics } from "@/lib/haptics";
import { trackLifecycleEvent } from "@/services/lifecycle-events";

export function ForgottenSaves() {
  const { t } = useTranslation();
  const { width } = useWindowDimensions();
  const [sessionDate] = useState(() => Date.now());
  const { data, refetch } = useQuery({ queryKey: homeQuickWinsBacklogQueryKey, queryFn: getBacklog, staleTime: 30_000 });
  useFocusEffect(useCallback(() => { void refetch(); }, [refetch]));
  const candidates = (data ?? []).filter(game => game.backlog.status === "want-to-play" && sessionDate - game.backlog.addedAt.getTime() >= 14 * 86400000)
    .sort((a, b) => a.backlog.addedAt.getTime() - b.backlog.addedAt.getTime());
  // Rotate daily, while holding the selection steady during this mounted session.
  const start = candidates.length ? Math.floor(sessionDate / 86400000) % candidates.length : 0;
  const games = [...candidates.slice(start), ...candidates.slice(0, start)].slice(0, 3);
  const details = useQueries({ queries: games.map(game => ({
    queryKey: ["games", "detail", "websites-v1", game.igdbId],
    queryFn: ({ signal }: { signal: AbortSignal }) => getGame(game.igdbId, { signal }),
    staleTime: 6 * 60 * 60_000,
  })) });
  const cardWidth = Math.min(420, width - 48);
  if (!games.length) return null;
  return <View style={styles.section}>
    <Link href={{ pathname: "/status/[status]", params: { status: "want-to-play" } }} asChild onPress={() => {
      appHaptics.navigate();
      trackLifecycleEvent("library_collection_opened", { collection: "want-to-play", source: "forgotten_saves" });
    }}>
      <Pressable accessibilityRole="link" accessibilityLabel={t("See all {{title}}", { title: t("Still on your wishlist") })} style={styles.headingRow}>
        <Text style={styles.heading}>{t("Still on your wishlist")}</Text>
        <SymbolView name={{ ios: "chevron.right", android: "chevron_right" }} size={20} tintColor={colors.textMuted} />
      </Pressable>
    </Link>
    <FlatList horizontal data={games} keyExtractor={game => String(game.igdbId)} showsHorizontalScrollIndicator={false}
      snapToInterval={cardWidth + 12} decelerationRate="fast" contentContainerStyle={styles.rail}
      renderItem={({ item: game, index }) => <View style={{ width: cardWidth }}>
        <Link href={{ pathname: "/game/[id]", params: { id: String(game.igdbId), source: "forgotten_save" } }} asChild
          onPress={() => { appHaptics.navigate(); trackLifecycleEvent("forgotten_save_opened", { game_id: game.igdbId }); }}>
          <Pressable accessibilityLabel={t("Open {{name}}", { name: game.name })}>
            <Link.AppleZoom><View collapsable={false} style={StyleSheet.flatten([styles.card, { height: cardWidth / 1.6 }])}>
              <RecommendationArtwork game={{ name: game.name, coverUrl: game.coverUrl, artworkUrl: details[index]?.data?.screenshots?.[0] ?? null }} />
              <LinearGradient colors={["transparent", "rgba(0,0,0,0.85)"]} style={StyleSheet.absoluteFill} />
              <View style={styles.copy}><Text numberOfLines={2} style={styles.title}>{game.name}</Text>
                <Text style={styles.age}>{t("Saved {{weeks}} weeks ago", { weeks: String(Math.floor((sessionDate - game.backlog.addedAt.getTime()) / (7 * 86400000))) })}</Text>
              </View>
            </View></Link.AppleZoom>
          </Pressable>
        </Link>
        {game.backlog.sourceUrl ? <GameSourceRow compact gameId={game.igdbId} sourceUrl={game.backlog.sourceUrl} /> : null}
      </View>} />
  </View>;
}
const styles = StyleSheet.create({
  section: { marginTop: 28, marginHorizontal: -16 },
  headingRow: { flexDirection: "row", alignItems: "center", gap: 12, marginHorizontal: 16, marginBottom: 16, minHeight: 44 },
  heading: { color: colors.text, fontSize: 20, fontWeight: "600", flex: 1 },
  rail: { paddingHorizontal: 16, gap: 12 },
  card: { overflow: "hidden", borderRadius: theme.radius.lg, borderCurve: "continuous", backgroundColor: colors.surface, borderWidth: 0.5, borderColor: colors.border },
  copy: { position: "absolute", left: 16, right: 16, bottom: 16, gap: 4 },
  title: { color: colors.text, fontSize: 18, fontWeight: "700" },
  age: { color: colors.textMuted, fontSize: 13 },
});
