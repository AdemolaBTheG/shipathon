import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { Link } from "expo-router";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useTranslation } from "react-i18next";
import Animated, {
  type SharedValue,
  useAnimatedReaction,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useDerivedValue,
  useReducedMotion,
  useSharedValue,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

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
  preview = false,
}: {
  games: CollectionGame[];
  layout: Layout;
  fontScale: number;
  onGameSelected?: (game: CollectionGame) => void;
  preview?: boolean;
}) {
  const reducedMotion = useReducedMotion();
  const scrollX = useSharedValue(0);
  const interval = layout.slotWidth + layout.gap;
  const gameCount = games.length;
  const initialCenter = Math.max(0, Math.min(gameCount - 1,
    (layout.contentWidth / 2 - layout.padding - layout.slotWidth / 2) / interval));
  const center = useDerivedValue(() => Math.max(0, Math.min(gameCount - 1,
    (scrollX.get() + layout.contentWidth / 2 - layout.padding - layout.slotWidth / 2) / interval)));
  const [backgroundIndex, setBackgroundIndex] = useState(Math.floor(initialCenter));
  useAnimatedReaction(
    () => preview && !reducedMotion ? Math.floor(center.get()) : -1,
    (index, previous) => {
      // Update the image window only when crossing a case, never every frame.
      if (index >= 0 && index !== previous) scheduleOnRN(setBackgroundIndex, index);
    },
  );
  const onScroll = useAnimatedScrollHandler((event) => {
    scrollX.set(event.contentOffset.x);
  });
  if (games.length === 0) return null;

  return (
    <View
      style={[styles.row, { width: preview ? layout.contentWidth : getShelfRowWidth(layout, games.length) }, preview && { paddingBottom: 0 }]}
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
        {preview ? (
          <View style={[StyleSheet.absoluteFill, { overflow: "hidden" }]}>
            {games.slice(
              reducedMotion ? 0 : Math.max(0, backgroundIndex - 2),
              reducedMotion ? 3 : backgroundIndex + 4,
            ).map((game, offset) => (
              <ShelfBlurCover
                key={game.igdbId}
                game={game}
                index={reducedMotion ? offset : Math.max(0, backgroundIndex - 2) + offset}
                center={center}
                width={layout.contentWidth}
                reducedMotion={reducedMotion}
              />
            ))}
            <LinearGradient
              colors={["rgba(10,12,13,0.85)", "rgba(10,12,13,0.12)", "rgba(10,12,13,0.7)"]}
              locations={[0, 0.5, 1]}
              style={StyleSheet.absoluteFill}
            />
            <LinearGradient
              colors={["rgba(10,12,13,0.8)", "rgba(10,12,13,0)", "rgba(10,12,13,0.8)"]}
              locations={[0, 0.5, 1]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 0 }}
              style={StyleSheet.absoluteFill}
            />
          </View>
        ) : null}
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
        style={[styles.ledge, { top: TOP_INSET + layout.coverHeight }, preview && { left: 0, right: 0, borderRadius: 0 }]}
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
      {preview ? (
        <Animated.FlatList
          onScroll={onScroll}
          scrollEventThrottle={16}
          horizontal
          data={games}
          keyExtractor={(game) => String(game.igdbId)}
          showsHorizontalScrollIndicator={false}
          snapToInterval={layout.slotWidth + layout.gap}
          snapToAlignment="start"
          decelerationRate="fast"
          disableIntervalMomentum
          directionalLockEnabled
          bounces={false}
          contentInsetAdjustmentBehavior="never"
          initialNumToRender={5}
          maxToRenderPerBatch={5}
          windowSize={3}
          extraData={layout}
          getItemLayout={(_, index) => ({ length: layout.slotWidth + layout.gap, offset: (layout.slotWidth + layout.gap) * index, index })}
          ItemSeparatorComponent={() => <View style={{ width: layout.gap }} />}
          contentContainerStyle={{ paddingHorizontal: layout.padding, paddingBottom: LEDGE_HEIGHT }}
          style={{ height: layout.coverHeight + LEDGE_HEIGHT }}
          renderItem={({ item: game }) => <ShelfGame game={game} layout={layout} fontScale={fontScale} onSelected={() => onGameSelected?.(game)} preview />}
        />
      ) : (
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
            preview={preview}
          />
        ))}
      </View>
      )}
    </View>
  );
}

function ShelfBlurCover({ game, index, center, width, reducedMotion }: {
  game: CollectionGame;
  index: number;
  center: SharedValue<number>;
  width: number;
  reducedMotion: boolean;
}) {
  const animatedStyle = useAnimatedStyle(() => ({
    opacity: reducedMotion ? 0.32 : 0.65 * Math.max(0, 1 - Math.abs(center.get() - index)),
  }));
  if (!game.coverUrl) return null;
  return (
    <Animated.View style={[StyleSheet.absoluteFill, animatedStyle]}>
      <Image
        source={game.coverUrl}
        contentFit="cover"
        blurRadius={70}
        transition={0}
        style={{ position: "absolute", top: -30, bottom: -30, left: -30, width: width + 60 }}
      />
    </Animated.View>
  );
}

function ShelfGame({
  game,
  layout,
  fontScale,
  onSelected,
  preview,
}: {
  game: CollectionGame;
  layout: Layout;
  fontScale: number;
  onSelected?: () => void;
  preview: boolean;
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
        {!preview ? <Text
          numberOfLines={2}
          style={[
            styles.title,
            { width: layout.slotWidth, minHeight: 38 * fontScale },
          ]}
        >
          {game.name}
        </Text> : null}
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
