import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { Link } from "expo-router";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useTranslation } from "react-i18next";
import { useReducedMotion } from "react-native-reanimated";

import { GameCoverPlaceholder } from "@/components/game-cover-placeholder";
import { appHaptics } from "@/lib/haptics";
import { colors } from "@/constants/theme";
import {
  type CollectionGame,
  type getCollectionLayout,
  getShelfRowWidth,
} from "@/lib/game-collection-layout";

type Layout = ReturnType<typeof getCollectionLayout>;
const TOP_INSET = 18;
const LEDGE_HEIGHT = 12;

export function GameCaseShelfRow({
  games,
  layout,
  fontScale,
  onGameSelected,
}: {
  games: CollectionGame[];
  layout: Layout;
  fontScale: number;
  onGameSelected?: (game: CollectionGame) => void;
}) {
  if (games.length === 0) return null;

  return (
    <View
      style={[styles.row, { width: getShelfRowWidth(layout, games.length) }]}
    >
      <View
        pointerEvents="none"
        style={[styles.backplate, { height: TOP_INSET + layout.coverHeight }]}
      >
        <LinearGradient
          colors={["#121212", "#191C1D", "#1F2224"]}
          locations={[0, 0.75, 1]}
          style={StyleSheet.absoluteFill}
        />
        <LinearGradient
          colors={[colors.background, "rgba(18,18,18,0)"]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 0 }}
          style={[styles.backplateEdge, { left: 0 }]}
        />
        <LinearGradient
          colors={["rgba(18,18,18,0)", colors.background]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 0 }}
          style={[styles.backplateEdge, { right: 0 }]}
        />
      </View>
      <View
        pointerEvents="none"
        style={[styles.ledge, { top: TOP_INSET + layout.coverHeight }]}
      >
        <LinearGradient
          colors={["#33383B", "#24282A"]}
          style={styles.ledgeTop}
        />
        <LinearGradient
          colors={["#2C3032", "#191B1D"]}
          style={styles.ledgeFace}
        />
      </View>
      <View
        style={{
          flexDirection: "row",
          gap: layout.gap,
          paddingHorizontal: layout.padding,
        }}
      >
        {games.map((game) => (
          <ShelfGame
            key={game.igdbId}
            game={game}
            layout={layout}
            fontScale={fontScale}
            onSelected={() => onGameSelected?.(game)}
          />
        ))}
      </View>
    </View>
  );
}

function ShelfGame({
  game,
  layout,
  fontScale,
  onSelected,
}: {
  game: CollectionGame;
  layout: Layout;
  fontScale: number;
  onSelected?: () => void;
}) {
  const { t } = useTranslation();
  const reducedMotion = useReducedMotion();
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const hasCover = Boolean(game.coverUrl && failedUrl !== game.coverUrl);
  // A native, non-flattened source view keeps Apple Zoom anchored to the case, not the shelf.
  const cover = (
    <View
      collapsable={false}
      style={{
        ...styles.case,
        width: layout.coverWidth,
        height: layout.coverHeight,
      }}
    >
      <LinearGradient
        colors={["#505659", "#171B1D", "#343A3D", "#111315"]}
        locations={[0, 0.35, 0.8, 1]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 0 }}
        style={styles.spine}
      />
      <View style={styles.front}>
        {hasCover ? (
          <Image
            source={game.coverUrl}
            contentFit="cover"
            recyclingKey={`${game.igdbId}:${game.coverUrl}`}
            onError={() => setFailedUrl(game.coverUrl)}
            style={StyleSheet.absoluteFill}
          />
        ) : (
          <GameCoverPlaceholder
            gameName={game.name}
            style={StyleSheet.absoluteFill}
          />
        )}
        <LinearGradient
          pointerEvents="none"
          colors={[
            "rgba(255,255,255,0.22)",
            "rgba(255,255,255,0)",
            "rgba(0,0,0,0.16)",
          ]}
          locations={[0, 0.25, 1]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 0.15 }}
          style={styles.sleeveEdge}
        />
        <View pointerEvents="none" style={styles.bevel} />
      </View>
    </View>
  );

  return (
    <Link
      onPress={() => { appHaptics.navigate(); onSelected?.(); }}
      href={{ pathname: "/game/[id]", params: { id: String(game.igdbId), source: "library" } }}
      asChild
    >
      <Pressable
        accessibilityLabel={t("Open {{name}}", { name: game.name })}
        accessibilityRole="button"
        style={{ width: layout.slotWidth, alignItems: "center" }}
      >
        <View
          style={[
            styles.caseShadow,
            { width: layout.coverWidth, height: layout.coverHeight },
          ]}
        >
          {reducedMotion ? cover : <Link.AppleZoom>{cover}</Link.AppleZoom>}
          <View pointerEvents="none" style={styles.contactShadow} />
        </View>
        <Text
          numberOfLines={2}
          style={[
            styles.title,
            { width: layout.slotWidth, minHeight: 38 * fontScale },
          ]}
        >
          {game.name}
        </Text>
      </Pressable>
    </Link>
  );
}

const styles = StyleSheet.create({
  row: { paddingTop: TOP_INSET, paddingBottom: 16 },
  backplate: { position: "absolute", left: 0, right: 0, top: 0 },
  backplateEdge: { position: "absolute", width: 24, top: 0, bottom: 0 },
  ledge: {
    position: "absolute",
    left: 8,
    right: 8,
    height: LEDGE_HEIGHT,
    borderRadius: 2,
    boxShadow: "0px 7px 10px rgba(0,0,0,0.45)",
  },
  ledgeTop: {
    height: 4,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "rgba(255,255,255,0.12)",
    borderTopLeftRadius: 2,
    borderTopRightRadius: 2,
  },
  ledgeFace: { flex: 1, borderBottomLeftRadius: 2, borderBottomRightRadius: 2 },
  caseShadow: { boxShadow: "3px 5px 7px rgba(0,0,0,0.55)", borderRadius: 4 },
  case: {
    backgroundColor: "#161A1C",
    borderRadius: 4,
    borderCurve: "continuous",
    overflow: "hidden",
  },
  spine: { position: "absolute", left: 0, top: 1, bottom: 1, width: 5 },
  front: {
    position: "absolute",
    left: 5,
    right: 1,
    top: 1,
    bottom: 2,
    overflow: "hidden",
    borderRadius: 2,
  },
  sleeveEdge: { position: "absolute", top: 0, bottom: 0, left: 0, width: 12 },
  bevel: {
    ...StyleSheet.absoluteFill,
    borderWidth: StyleSheet.hairlineWidth,
    borderTopColor: "rgba(255,255,255,0.42)",
    borderLeftColor: "rgba(255,255,255,0.2)",
    borderRightColor: "rgba(0,0,0,0.35)",
    borderBottomColor: "rgba(0,0,0,0.5)",
    borderRadius: 2,
  },
  contactShadow: {
    position: "absolute",
    bottom: -2,
    left: 1,
    right: -2,
    height: 3,
    borderRadius: 2,
    backgroundColor: "rgba(0,0,0,0.5)",
    boxShadow: "0px 1px 3px rgba(0,0,0,0.6)",
  },
  title: {
    marginTop: LEDGE_HEIGHT + 12,
    fontSize: 13,
    lineHeight: 19,
    fontWeight: "500",
    color: colors.text,
    textAlign: "center",
  },
});
