import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { Link, Stack } from "expo-router";
import { Image } from "expo-image";
import { SymbolView } from "expo-symbols";
import { useTranslation } from "react-i18next";
import { useQueryClient } from "@tanstack/react-query";
import * as Burnt from "burnt";
import { PressableScale } from "pressto";
import { colors, theme } from "@/constants/theme";
import { getGamePlatform } from "@/constants/game-platforms";
import { GameCoverPlaceholder } from "@/components/game-cover-placeholder";
import { GameSearchResultRow } from "@/components/game-search-result";
import { usePlatformDiscovery } from "@/hooks/use-platform-discovery";
import { homeQuickWinsBacklogQueryKey } from "@/hooks/use-quick-win-games";
import { saveGameToBacklog, undoDiscoverySave } from "@/db/repository";
import { BacklogSaveCancelledError } from "@/lib/backlog-save-limit";
import { appHaptics } from "@/lib/haptics";
import { getHomeRailCoverMetrics } from "@/lib/home-rail-layout";
import { getPlatformPreferenceScore } from "@/lib/platform-preferences";
import type { GameSearchResult } from "@/lib/igdb";
import { syncSharedBacklog } from "@/services/sharing";
import { trackLifecycleEvent } from "@/services/lifecycle-events";

export function PlatformDiscovery({ full = false, onSaved }: { full?: boolean; onSaved?: () => void }) {
  const { t } = useTranslation();
  const [retainedIds, setRetainedIds] = useState<Set<number>>(new Set());
  const [undoSave, setUndoSave] = useState<{ gameId: number; itemId: string; name: string } | null>(null);
  const feed = usePlatformDiscovery(retainedIds);
  useEffect(() => {
    if (!undoSave) return;
    const timer = setTimeout(() => setUndoSave(null), 8000);
    return () => clearTimeout(timer);
  }, [undoSave]);
  const client = useQueryClient();
  const lock = useRef(false);
  const [savingId, setSavingId] = useState<number | null>(null);
  const { width } = useWindowDimensions();
  const cover = getHomeRailCoverMetrics(width);
  const title = feed.platformIds.length === 1
    ? t("Popular on {{platform}}", { platform: getGamePlatform(feed.platformIds[0])?.label ?? "" })
    : t("Popular on your platforms");
  async function add(game: GameSearchResult) {
    if (lock.current) return;
    lock.current = true;
    setSavingId(game.id);
    try {
      let createdId: string | null = null;
      await saveGameToBacklog(game, { analyticsSource: "home_platform_discovery", onCreated: id => { createdId = id; } });
      setRetainedIds(ids => new Set(ids).add(game.id));
      setUndoSave(createdId ? { gameId: game.id, itemId: createdId, name: game.name } : null);
      appHaptics.saved();
      onSaved?.();
      await client.invalidateQueries({ queryKey: homeQuickWinsBacklogQueryKey });
      void syncSharedBacklog({ force: true }).catch(() => {});

    } catch (error) {
      if (!(error instanceof BacklogSaveCancelledError)) {
        appHaptics.error(error);
        Burnt.toast({ preset: "error", title: t("Unable to add game") });
      }
    } finally { lock.current = false; setSavingId(null); }
  }
  async function undo() {
    if (!undoSave || lock.current) return;
    const saved = undoSave;
    lock.current = true;
    setSavingId(saved.gameId);
    try {
      const removed = await undoDiscoverySave(saved.gameId, saved.itemId);
      if (removed) appHaptics.removed();
      else appHaptics.selection();
      setUndoSave(null);
      onSaved?.();
      await client.invalidateQueries({ queryKey: homeQuickWinsBacklogQueryKey });
      void syncSharedBacklog({ force: true }).catch(() => {});
      Burnt.toast({ title: t(removed ? "Save undone" : "Game changed; kept in backlog") });
    } catch (error) {
      appHaptics.error(error);
      Burnt.toast({ preset: "error", title: t("Unable to undo save") });
    } finally { lock.current = false; setSavingId(null); }
  }
  const more = () => { if (feed.hasNextPage && !feed.isFetching && !feed.isFetchNextPageError) void feed.fetchNextPage(); };
  const action = (label: string, onPress: () => void) => <Pressable accessibilityRole="button" onPress={() => { appHaptics.selection(); onPress(); }} style={styles.action}><Text style={styles.text}>{label}</Text></Pressable>;
  const empty = feed.loading ? <ActivityIndicator color={colors.primary} style={styles.state} /> : feed.failed ? (
    <View style={styles.state}><Text style={styles.muted}>{t("Unable to load games")}</Text>{action(t("Retry"), feed.retryAll)}</View>
  ) : !feed.platformIds.length ? (
    <View style={styles.state}><Text style={styles.muted}>{t("Choose your platforms to discover games.")}</Text><Link href="/platforms" onPress={appHaptics.navigate} style={styles.action}><Text style={styles.text}>{t("Preferred platforms")}</Text></Link></View>
  ) : (
    <View style={styles.state}><Text style={styles.muted}>{t("You’re caught up with these picks.")}</Text>{feed.hasNextPage ? action(t("Load more"), more) : null}</View>
  );
  const footer = feed.isFetchingNextPage ? <ActivityIndicator color={colors.primary} style={styles.state} /> : feed.isFetchNextPageError
    ? action(t("Couldn’t load more. Retry"), () => void feed.fetchNextPage())
    : feed.hasNextPage ? action(t("Load more"), more) : null;
  return (
    <View style={full ? styles.screen : styles.section}>
      {full ? <Stack.Screen options={{ title, headerStyle: { backgroundColor: colors.background }, headerTintColor: colors.text, headerBackButtonDisplayMode: "minimal" }} /> : (
        <Link href="/discover-platforms" onPress={() => { appHaptics.navigate(); trackLifecycleEvent("home_feed_opened", { collection: "platform-discovery" }); }} asChild>
          <Pressable accessibilityLabel={t("See all {{title}}", { title })} style={styles.heading}>
            <View style={{ flex: 1, gap: 4 }}><Text style={styles.title}>{title}</Text><Text style={styles.muted}>{t("Find your next game")}</Text></View>
            <SymbolView name={{ ios: "chevron.right", android: "chevron_right" }} size={20} tintColor={colors.textMuted} />
          </Pressable>
        </Link>
      )}
      <FlatList
        horizontal={!full}
        data={feed.games}
        keyExtractor={game => String(game.id)}
        contentInsetAdjustmentBehavior={full ? "automatic" : "never"}
        contentContainerStyle={full ? styles.fullContent : styles.rail}
        showsHorizontalScrollIndicator={false}
        onEndReached={more}
        onEndReachedThreshold={0.5}
        ListEmptyComponent={empty}
        ListFooterComponent={footer}
        renderItem={({ item: game, index }) => full ? (
          <GameSearchResultRow game={game} index={index} total={feed.games.length} coverWidth={68} coverHeight={96} status={feed.savedIds.has(game.id) ? "want-to-play" : null} isSaving={savingId === game.id} onAdd={add} />
        ) : (
          <View style={{ width: cover.width }}>
            <Link href={{ pathname: "/game/[id]", params: { id: game.id, source: "platform_discovery" } }} onPress={appHaptics.navigate} asChild>
              <Pressable accessibilityLabel={t("Open {{name}}", { name: game.name })}>
                <Link.AppleZoom><View collapsable={false} style={{ width: cover.width, height: cover.height, borderRadius: 16, overflow: "hidden" }}>
                  {game.coverUrl ? <Image source={game.coverUrl} contentFit="cover" style={StyleSheet.absoluteFill} /> : <GameCoverPlaceholder gameName={game.name} style={StyleSheet.absoluteFill} />}
                </View></Link.AppleZoom>
                <Text numberOfLines={2} style={styles.gameTitle}>{game.name}</Text>
              </Pressable>
            </Link>
            <View style={styles.cardFooter}>
              {feed.platformIds.length > 1 ? <Text numberOfLines={1} style={[styles.muted, { fontSize: 12 }]}>{game.platforms.find(platform => getPlatformPreferenceScore([platform], feed.preferences) > 0)}</Text> : null}
              <PressableScale accessibilityRole="button" accessibilityLabel={feed.savedIds.has(game.id) ? t("Added to backlog") : t("Add {{name}} to your backlog", { name: game.name })}
                accessibilityState={{ disabled: savingId !== null || feed.savedIds.has(game.id), busy: savingId === game.id }}
                disabled={savingId !== null || feed.savedIds.has(game.id)}
                onPress={() => void add(game)}
                hitSlop={{ top: 4, bottom: 4 }}
                style={[styles.add, savingId !== null && savingId !== game.id && styles.addDisabled]}>
                {savingId === game.id ? <ActivityIndicator color={colors.surface} /> : <SymbolView name={feed.savedIds.has(game.id) ? { ios: "checkmark", android: "check" } : { ios: "plus", android: "add" }} size={16} tintColor={colors.surface} />}
                <Text style={styles.addLabel}>{t(feed.savedIds.has(game.id) ? "Added" : "Add")}</Text>
              </PressableScale>
            </View>
          </View>
        )}
      />
      {undoSave ? <View accessibilityLiveRegion="polite" style={styles.undoBar}>
        <View style={{ flex: 1, gap: 2 }}><Text style={styles.text}>{t("Added to backlog")}</Text><Text numberOfLines={1} style={[styles.muted, { fontSize: 12 }]}>{undoSave.name}</Text></View>
        <PressableScale accessibilityRole="button" disabled={savingId !== null} onPress={() => void undo()} style={styles.action}>
          <Text style={styles.text}>{t("Undo")}</Text>
        </PressableScale>
      </View> : null}
    </View>
  );
}
const styles = StyleSheet.create({
  undoBar: { flexDirection: "row", alignItems: "center", marginHorizontal: 16, marginVertical: 8, paddingLeft: 16, borderRadius: 12, backgroundColor: colors.surface },
  screen: { flex: 1, backgroundColor: colors.background },
  section: { marginHorizontal: -16, marginTop: 28, marginBottom: 12 },
  heading: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, marginBottom: 16 },
  title: { color: colors.text, fontSize: 20, fontWeight: "600" },
  text: { color: colors.text, fontWeight: "600" },
  muted: { color: colors.textMuted, fontSize: 16 },
  rail: { paddingHorizontal: 16, gap: 12 },
  fullContent: { padding: 16, paddingBottom: 40 },
  gameTitle: { color: colors.text, fontSize: 14, fontWeight: "600", marginTop: 8 },
  cardFooter: { marginTop: "auto", paddingTop: 6, gap: 10 },
  add: {
    width: "100%",
    minHeight: 36,
    paddingHorizontal: 12,
    paddingVertical: 6,
    flexDirection: "row",
    gap: 6,
    borderRadius: theme.radius.sm + 4,
    borderCurve: "continuous",
    backgroundColor: colors.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  addLabel: { color: colors.surface, fontSize: 14, fontWeight: "600", flexShrink: 1, textAlign: "center" },
  addDisabled: { opacity: 0.45 },
  state: { padding: 20, gap: 12 },
  action: { padding: 14, minHeight: 44 },
});
