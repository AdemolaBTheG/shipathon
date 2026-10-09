import { Link } from "expo-router";
import { SymbolView } from "expo-symbols";
import { Pressable } from "react-native";
import { appHaptics } from "@/lib/haptics";
import { trackLifecycleEvent } from "@/services/lifecycle-events";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  type FlatList,
  type ViewToken,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import Animated, {
  Easing,
  Extrapolation,
  FadeIn,
  FadeInDown,
  FadeOut,
  FadeOutUp,
  LinearTransition,
  interpolate,
  type SharedValue,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
} from "react-native-reanimated";

import { IncomingRecommendationCard } from "@/components/incoming-recommendation-card";
import { isPreviewRecommendation } from "@/constants/recommendation-preview";
import { colors, theme } from "@/constants/theme";
import type { IncomingGameRecommendation } from "@/services/game-recommendations";

const viewabilityConfig = { itemVisiblePercentThreshold: 75, minimumViewTime: 300 };
const GAP = 12;
const easeOut = Easing.bezier(0.23, 1, 0.32, 1);
const enter = FadeInDown.duration(220).easing(easeOut);
const exit = FadeOutUp.duration(160).easing(easeOut);
const reducedEnter = FadeIn.duration(120);
const reducedExit = FadeOut.duration(100);
const reflow = LinearTransition.duration(240).easing(easeOut);

export function IncomingRecommendationsRail({
  recommendations: allRecommendations,
  trackedGameIds,
  isVisible,
}: {
  recommendations: IncomingGameRecommendation[];
  isVisible: boolean;
  trackedGameIds: number[];
}) {
  const { t } = useTranslation();
  const recommendations = allRecommendations.slice(0, 3);
  const seen = useRef(new Set<string>());
  const [visibleRecommendations, setVisibleRecommendations] = useState<IncomingGameRecommendation[]>([]);
  const onViewableItemsChanged = useCallback(({ viewableItems }: { viewableItems: ViewToken<IncomingGameRecommendation>[] }) => {
    setVisibleRecommendations(viewableItems.map(({ item }) => item));
  }, []);
  useEffect(() => {
    if (!isVisible) return;
    for (const recommendation of visibleRecommendations) {
      if (isPreviewRecommendation(recommendation.id) || seen.current.has(recommendation.id)) continue;
      seen.current.add(recommendation.id);
      trackLifecycleEvent("game_recommendation_viewed", {
        game_id: recommendation.game.id,
        has_note: Boolean(recommendation.note),
      });
    }
  }, [isVisible, visibleRecommendations]);
  const { width } = useWindowDimensions();
  const reducedMotion = useReducedMotion();
  const [measuredWidth, setMeasuredWidth] = useState<number | null>(null);
  const listRef = useRef<FlatList<IncomingGameRecommendation>>(null);
  const scrollX = useSharedValue(0);
  const selected = useRef({ id: "", index: 0, ids: "", stride: 0 });
  const viewportWidth = Math.min(width, measuredWidth ?? width);
  const cardWidth = Math.round((viewportWidth - theme.spacing.md * 2) * 0.85);
  const sidePadding = theme.spacing.md;
  const stride = cardWidth + GAP;
  const ids = recommendations.map((item) => item.id).join("|");
  const onScroll = useAnimatedScrollHandler((event) => {
    scrollX.set(event.contentOffset.x);
  });

  useLayoutEffect(() => {
    const previous = selected.current;
    if (previous.ids === ids && previous.stride === stride) return;
    const nextIds = ids ? ids.split("|") : [];
    const retainedIndex = nextIds.indexOf(previous.id);
    const index =
      retainedIndex >= 0
        ? retainedIndex
        : Math.max(0, Math.min(previous.index, nextIds.length - 1));
    selected.current = { id: nextIds[index] ?? "", index, ids, stride };
    const offset = index * stride;
    scrollX.set(offset);
    // Preserve the leading game on resize; after removal, align its next neighbor.
    const frame = requestAnimationFrame(() => {
      listRef.current?.scrollToOffset({ offset, animated: false });
    });
    return () => cancelAnimationFrame(frame);
  }, [ids, stride, scrollX]);

  function rememberSelection(event: NativeSyntheticEvent<NativeScrollEvent>) {
    const offset =
      event.nativeEvent.targetContentOffset?.x ??
      event.nativeEvent.contentOffset.x;
    const index = Math.max(
      0,
      Math.min(Math.round(offset / stride), recommendations.length - 1),
    );
    selected.current = {
      id: recommendations[index]?.id ?? "",
      index,
      ids,
      stride,
    };
  }

  return (
    <View
      collapsable={false}
      onLayout={(event) => setMeasuredWidth(event.nativeEvent.layout.width)}
      style={styles.boundary}
    >
      {recommendations.length > 0 ? (
        <Animated.View
          entering={reducedMotion ? reducedEnter : enter}
          exiting={reducedMotion ? reducedExit : exit}
        >
          <Link href="/recommendations" asChild onPress={appHaptics.navigate}>
            <Pressable accessibilityRole="link" accessibilityLabel={t("See all {{title}}", { title: t("Recommended by friends") })} style={styles.heading}>
              <Text style={styles.title}>{t("Recommended by friends")}</Text>
              <SymbolView name={{ ios: "chevron.right", android: "chevron_right" }} size={20} tintColor={colors.textMuted} />
            </Pressable>
          </Link>
          <Animated.FlatList
            ref={listRef}
            accessibilityLabel={t("Recommended by friends")}
            horizontal
            data={recommendations}
            viewabilityConfig={viewabilityConfig}
            onViewableItemsChanged={onViewableItemsChanged}
            extraData={{ trackedGameIds, cardWidth, reducedMotion }}
            keyExtractor={(item) => item.id}
            itemLayoutAnimation={reducedMotion ? undefined : reflow}
            CellRendererComponentStyle={styles.cell}
            contentContainerStyle={[
              styles.content,
              { paddingLeft: sidePadding, paddingRight: viewportWidth - cardWidth - sidePadding },
            ]}
            renderItem={({ item, index }) => (
              <Animated.View
                collapsable={false}
                exiting={reducedMotion ? reducedExit : exit}
                style={[styles.item, { width: cardWidth }]}
              >
                <SwipeCard
                  index={index}
                  stride={stride}
                  scrollX={scrollX}
                  reducedMotion={reducedMotion}
                >
                  <IncomingRecommendationCard
                    recommendation={item}
                    alreadyTracked={
                      !isPreviewRecommendation(item.id) &&
                      trackedGameIds.includes(item.game.id)
                    }
                  />
                </SwipeCard>
              </Animated.View>
            )}
            ItemSeparatorComponent={Separator}
            snapToInterval={stride}
            snapToAlignment="start"
            onScroll={onScroll}
            scrollEventThrottle={16}
            onScrollEndDrag={rememberSelection}
            onMomentumScrollEnd={rememberSelection}
            disableIntervalMomentum
            decelerationRate="fast"
            showsHorizontalScrollIndicator={false}
            removeClippedSubviews={false}
            contentInsetAdjustmentBehavior="never"
            style={styles.list}
          />
        </Animated.View>
      ) : null}
    </View>
  );
}

function SwipeCard({
  children,
  index,
  stride,
  scrollX,
  reducedMotion,
}: {
  children: React.ReactNode;
  index: number;
  stride: number;
  scrollX: SharedValue<number>;
  reducedMotion: boolean;
}) {
  const swipeStyle = useAnimatedStyle(() => {
    if (reducedMotion)
      return { opacity: 1, transform: [{ scale: 1 }, { translateY: 0 }] };
    const distance = (scrollX.get() - index * stride) / stride;
    return {
      opacity: interpolate(
        distance,
        [-1, 0, 1],
        [0.7, 1, 0.7],
        Extrapolation.CLAMP,
      ),
      transform: [
        {
          translateY: interpolate(
            distance,
            [-1, 0, 1],
            [8, 0, 8],
            Extrapolation.CLAMP,
          ),
        },
        {
          scale: interpolate(
            distance,
            [-1, 0, 1],
            [0.94, 1, 0.94],
            Extrapolation.CLAMP,
          ),
        },
      ],
    };
  });

  return (
    <Animated.View style={[styles.item, swipeStyle]}>{children}</Animated.View>
  );
}

function Separator() {
  return <View style={styles.separator} />;
}

const styles = StyleSheet.create({
  boundary: { marginHorizontal: -theme.spacing.md },
  heading: { flexDirection: "row", alignItems: "center", gap: 12, marginHorizontal: theme.spacing.md, marginTop: theme.spacing.lg, minHeight: 44 },
  title: {
    flex: 1,
    color: colors.text,
    fontSize: theme.size.lg + 2,
    fontWeight: "600",
  },
  list: { flexGrow: 0 },
  content: { paddingVertical: theme.spacing.md },
  cell: { alignSelf: "stretch" },
  item: { flex: 1 },
  separator: { width: GAP },
});
