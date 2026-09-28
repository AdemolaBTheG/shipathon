import { LegendList } from "@legendapp/list";
import { Image } from "expo-image";
import { Link } from "expo-router";
import { useMemo, useState, type ReactElement } from "react";
import { Pressable, StyleSheet, useWindowDimensions, View } from "react-native";
import { useReducedMotion } from "react-native-reanimated";
import { useTranslation } from "react-i18next";

import { GameCaseShelfRow } from "@/components/game-case-shelf-row";
import { GameCoverPlaceholder } from "@/components/game-cover-placeholder";
import { appHaptics } from "@/lib/haptics";
import { colors } from "@/constants/theme";
import {
  type CollectionGame,
  type CollectionView,
  getCollectionLayout,
  groupCollectionGames,
} from "@/lib/game-collection-layout";

export function GameCollectionList({
  games,
  view,
  emptyState,
  onGameSelected,
}: {
  games: CollectionGame[];
  view: CollectionView;
  emptyState: ReactElement;
  onGameSelected?: (game: CollectionGame) => void;
}) {
  const { width, fontScale } = useWindowDimensions();
  const { t } = useTranslation();
  const [measuredWidth, setMeasuredWidth] = useState<number | null>(null);
  const layout = getCollectionLayout(measuredWidth ?? width, fontScale, view);
  const rows = useMemo(
    () => groupCollectionGames(games, layout.columns),
    [games, layout.columns],
  );
  const reducedMotion = useReducedMotion();

  return (
    <View
      style={styles.container}
      onLayout={(event) => setMeasuredWidth(event.nativeEvent.layout.width)}
    >
      <LegendList
        accessibilityLabel={view === "shelf" ? t("Shelf") : t("Grid")}
        data={rows}
        extraData={{ view, layout, reducedMotion, fontScale }}
        keyExtractor={(row) => String(row[0].igdbId)}
        maintainVisibleContentPosition
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={styles.content}
        ListEmptyComponent={emptyState}
        renderItem={({ item }) => (
          <View style={{ width: layout.contentWidth, alignSelf: "center" }}>
            {view === "shelf" ? (
              <GameCaseShelfRow
                games={item}
                layout={layout}
                fontScale={fontScale}
                onGameSelected={onGameSelected}
              />
            ) : (
              <View
                style={[
                  styles.gridRow,
                  { gap: layout.gap, paddingHorizontal: layout.padding },
                ]}
              >
                {item.map((game) => (
                  <GridGame
                    key={game.igdbId}
                    game={game}
                    width={layout.coverWidth}
                    height={layout.coverHeight}
                    reducedMotion={reducedMotion}
                    onSelected={() => onGameSelected?.(game)}
                  />
                ))}
              </View>
            )}
          </View>
        )}
        style={styles.list}
      />
    </View>
  );
}

function GridGame({
  game,
  width,
  height,
  reducedMotion,
  onSelected,
}: {
  game: CollectionGame;
  width: number;
  height: number;
  reducedMotion: boolean;
  onSelected?: () => void;
}) {
  const cover = (
    <View collapsable={false} style={{ ...styles.gridCover, width, height }}>
      {game.coverUrl ? (
        <Image
          source={game.coverUrl}
          contentFit="cover"
          style={StyleSheet.absoluteFill}
          transition={reducedMotion ? 0 : 180}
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
    <Link
      onPress={() => { appHaptics.navigate(); onSelected?.(); }}
      href={{ pathname: "/game/[id]", params: { id: String(game.igdbId), source: "library" } }}
      asChild
    >
      <Pressable
        accessibilityLabel={game.name}
        accessibilityRole="button"
        style={{ width, height }}
      >
        {reducedMotion ? cover : <Link.AppleZoom>{cover}</Link.AppleZoom>}
      </Pressable>
    </Link>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  list: { flex: 1 },
  content: { paddingTop: 16, paddingBottom: 32 },
  gridRow: { flexDirection: "row", paddingBottom: 16 },
  gridCover: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    borderCurve: "continuous",
    overflow: "hidden",
  },
});
