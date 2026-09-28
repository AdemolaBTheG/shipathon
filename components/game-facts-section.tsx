import { useEffect, useRef, useState } from "react";
import { trackLifecycleEvent } from "@/services/lifecycle-events";
import { useQuery } from "@tanstack/react-query";
import { useLocalSearchParams } from "expo-router";
import { useTranslation } from "react-i18next";
import { ActivityIndicator, StyleSheet, useWindowDimensions, View } from "react-native";

import { GameFactDeck } from "@/components/game-fact-deck";
import { Text } from "@/components/Themed";
import { colors } from "@/constants/theme";
import { getGameFactLocale } from "@/lib/game-facts";
import { gameFactsQueryKey, getOrRequestGameFacts } from "@/services/game-facts";

export function GameFactsSection({ gameId, viewabilitySignal }: { gameId: number; viewabilitySignal: number }) {
  const { t, i18n } = useTranslation();
  const { height: screenHeight } = useWindowDimensions();
  const sectionRef = useRef<View>(null);
  const trackedOutcome = useRef<string | null>(null);
  const [visibleSet, setVisibleSet] = useState<string | null>(null);
  const { factsPreview } = useLocalSearchParams<{ factsPreview?: string }>();
  const previewCount = __DEV__ && gameId === 71 && ["1", "2", "3"].includes(factsPreview ?? "") ? Number(factsPreview) : 0;
  const locale = getGameFactLocale(i18n.resolvedLanguage ?? i18n.language);
  const query = useQuery({
    queryKey: gameFactsQueryKey(gameId, locale),
    queryFn: ({ signal }) => getOrRequestGameFacts(gameId, locale, signal),
    enabled: previewCount === 0,
    staleTime: (query) =>
      query.state.data?.status === "ready" ||
      query.state.data?.status === "empty"
        ? 86_400_000
        : 0,
    gcTime: 86_400_000,
    retry: false,
    refetchOnWindowFocus: false,
  });

  const setKey = `${gameId}:${locale}:${query.data?.generatedAt ?? "pending"}`;
  function checkVisibility() {
    sectionRef.current?.measureInWindow((_x, y, _width, height) => {
      // The title alone is not a deck impression: at least 120px of cards must be visible.
      if (height > 120 && y + 160 < screenHeight && y + height > 120) setVisibleSet(setKey);
    });
  }
  useEffect(() => {
    sectionRef.current?.measureInWindow((_x, y, _width, height) => {
      if (height > 120 && y + 160 < screenHeight && y + height > 120) setVisibleSet(setKey);
    });
  }, [screenHeight, setKey, viewabilitySignal, query.data?.facts.length]);
  useEffect(() => {
    if (previewCount || query.isFetching || (!query.data && !query.isError)) return;
    const outcome = `${gameId}:${locale}:${query.isError ? "error" : query.data?.status}`;
    if (trackedOutcome.current === outcome) return;
    trackedOutcome.current = outcome;
    trackLifecycleEvent(query.isError ? "game_facts_failed" : "game_facts_loaded", {
      game_id: gameId, locale, status: query.data?.status, fact_count: query.data?.facts.length ?? 0,
    });
  }, [gameId, locale, previewCount, query.data, query.isError, query.isFetching]);

  if (__DEV__ && previewCount > 0) {
    // Keep visual-test fixtures behind Metro's development-only branch.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { gameFactsPreview } = require("../tests/fixtures/game-facts-preview") as typeof import("../tests/fixtures/game-facts-preview");
    return (
      <View style={styles.section}>
        <Text style={styles.title}>Behind the game · Development preview</Text>
        <GameFactDeck key={`preview-${previewCount}`} facts={gameFactsPreview.slice(0, previewCount)} />
      </View>
    );
  }

  if (!query.data?.facts.length && !query.isFetching) return null;
  return (
    <View ref={sectionRef} onLayout={checkVisibility} style={styles.section}>
      <Text style={styles.title}>{t("Behind the game")}</Text>
      {query.data?.facts.length ? (
        <GameFactDeck key={`${gameId}:${locale}:${query.data.generatedAt}`} facts={query.data.facts} gameId={gameId} isVisible={visibleSet === setKey} />
      ) : (
        <View style={styles.loading} accessibilityRole="progressbar" accessibilityLabel={t("Finding the story behind the game")}>
          <ActivityIndicator color={colors.textMuted} />
          <Text style={styles.caption}>{t("Finding the story behind the game")}</Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { marginTop: 30, gap: 18 },
  title: { color: colors.text, fontSize: 18, fontWeight: "600" },
  loading: { paddingVertical: 24, alignItems: "center", gap: 12 },
  caption: { fontSize: 14, color: colors.textMuted, textAlign: "center" },
});
