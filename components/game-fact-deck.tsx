import { useIsFocused } from "expo-router";
import { trackLifecycleEvent } from "@/services/lifecycle-events";
import * as Burnt from "burnt";
import { SymbolView } from "expo-symbols";
import * as WebBrowser from "expo-web-browser";
import { PressableScale } from "pressto";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  AccessibilityInfo,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
  cancelAnimation,
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  type SharedValue,
} from "react-native-reanimated";
import { scheduleOnRN, scheduleOnUI } from "react-native-worklets";

import { colors, theme } from "@/constants/theme";
import { factPosition, shouldCycleFact, type GameFact } from "@/lib/game-facts";
import { appHaptics } from "@/lib/haptics";

type Motion = {
  active: SharedValue<number>;
  x: SharedValue<number>;
  recycling: SharedValue<number>;
  width: number;
  count: number;
  reduceMotion: boolean;
};

function FactCard({
  fact,
  gameId,
  index,
  selected,
  motion,
  measure,
}: {
  fact: GameFact;
  gameId?: number;
  index: number;
  selected: boolean;
  motion: Motion;
  measure: (height: number) => void;
}) {
  const { t } = useTranslation();
  const { active, x, recycling, width, count, reduceMotion } = motion;
  const style = useAnimatedStyle(() => {
    const rank = factPosition(index, active.get(), count);
    const returning = recycling.get() === index;
    const progress =
      recycling.get() < 0 ? Math.min(Math.abs(x.get()) / (width * 0.9), 1) : 0;
    const depth = rank === 0 ? 0 : rank - progress;
    return {
      zIndex: returning ? 0 : count - rank,
      opacity: rank > 2 ? 0 : 1,
      transform: [
        {
          translateX: reduceMotion
            ? 0
            : returning || (rank === 0 && recycling.get() < 0)
              ? x.get()
              : 0,
        },
        { translateY: reduceMotion ? 0 : -14 * Math.min(depth, 2) },
        { scale: reduceMotion ? 1 : 1 - Math.min(depth, 2) * 0.045 },
        {
          rotate:
            reduceMotion || rank !== 0 || recycling.get() >= 0
              ? "0deg"
              : `${interpolate(x.get(), [-width, width], [-9, 9])}deg`,
        },
      ],
    };
  });
  async function openSource(url: string) {
    if (gameId) trackLifecycleEvent("game_fact_source_open_requested", { game_id: gameId, fact_position: index + 1 });
    appHaptics.navigate();
    try {
      const result = await WebBrowser.openBrowserAsync(url);
      if (gameId) trackLifecycleEvent(result.type === WebBrowser.WebBrowserResultType.LOCKED ? "game_fact_source_open_failed" : "game_fact_source_open_completed", { game_id: gameId, fact_position: index + 1, browser_result: result.type });
    } catch {
      if (gameId) trackLifecycleEvent("game_fact_source_open_failed", { game_id: gameId, fact_position: index + 1, reason: "browser_error" });
      appHaptics.error();
      Burnt.toast({ preset: "error", title: t("Unable to open link") });
    }
  }
  return (
    <Animated.View
      style={[styles.card, style]}
      pointerEvents={selected ? "auto" : "none"}
      accessibilityElementsHidden={!selected}
      importantForAccessibility={selected ? "auto" : "no-hide-descendants"}
    >
      <View
        style={styles.cardContent}
        onLayout={(event) => measure(event.nativeEvent.layout.height)}
      >
        <Text style={styles.factTitle}>{fact.title}</Text>
        <Text style={styles.factText}>{fact.text}</Text>
        <PressableScale
          accessibilityRole="link"
          accessibilityLabel={`${t("Read source")}: ${fact.sourceTitle}`}
          onPress={() => openSource(fact.sourceUrl)}
          style={styles.source}
        >
          <Text style={styles.sourceText}>{t("Read source")}</Text>
          <SymbolView
            name={{ ios: "arrow.up.right", android: "open_in_new" }}
            size={12}
            tintColor={colors.textMuted}
          />
        </PressableScale>
      </View>
    </Animated.View>
  );
}

export function GameFactDeck({ facts, gameId, isVisible = false }: { facts: GameFact[]; gameId?: number; isVisible?: boolean }) {
  if (!facts.length) return null;
  // A corrected or shortened set needs a fresh gesture/accessibility position.
  return <FactDeckContent key={facts.map((fact) => fact.id).join(":")} facts={facts} gameId={gameId} isVisible={isVisible} />;
}

function FactDeckContent({ facts, gameId, isVisible }: { facts: GameFact[]; gameId?: number; isVisible: boolean }) {
  const { t } = useTranslation();
  const isFocused = useIsFocused();
  const { width: windowWidth } = useWindowDimensions();
  const reduceMotion = useReducedMotion();
  const [layout, setLayout] = useState({
    width: Math.max(windowWidth - 40, 1),
    heights: {} as Record<string, number>,
  });
  const [selected, setSelected] = useState(0);
  const viewedPositions = useRef(new Set<number>());
  useEffect(() => {
    if (!gameId || !isVisible || !isFocused || viewedPositions.current.has(selected)) return;
    viewedPositions.current.add(selected);
    trackLifecycleEvent("game_fact_viewed", { game_id: gameId, fact_position: selected + 1, fact_count: facts.length });
  }, [facts.length, gameId, isFocused, isVisible, selected]);
  const active = useSharedValue(0);
  const x = useSharedValue(0);
  const recycling = useSharedValue(-1);
  const busy = useSharedValue(false);
  const startX = useSharedValue(0);
  const count = facts.length;
  const width = layout.width;
  const height = Math.max(240, ...Object.values(layout.heights));

  function announce(index: number, interaction: "swipe" | "button", direction: number) {
    if (gameId) trackLifecycleEvent("game_fact_cycled", { game_id: gameId, fact_position: index + 1, fact_count: count, interaction, direction: direction < 0 ? "left" : "right" });
    setSelected(index);
    AccessibilityInfo.announceForAccessibility(
      `${t("Fact {{current}} of {{total}}", { current: String(index + 1), total: String(count) })}. ${facts[index].title}`,
    );
  }
  function cycle(direction: number, velocity = 0, interaction: "swipe" | "button" = "swipe") {
    "worklet";
    if (busy.get() || count < 2) return;
    busy.set(true);
    scheduleOnRN(appHaptics.menuSelect);
    if (reduceMotion) {
      const next = (active.get() + 1) % count;
      active.set(next);
      x.set(0);
      busy.set(false);
      scheduleOnRN(announce, next, interaction, direction);
      return;
    }
    x.set(
      withSpring(
        direction * width * 0.9,
        { duration: 220, dampingRatio: 1, velocity },
        (finished) => {
          if (!finished) {
            busy.set(false);
            return;
          }
          recycling.set(active.get());
          const next = (active.get() + 1) % count;
          active.set(next);
          scheduleOnRN(announce, next, interaction, direction);
          x.set(
            withSpring(0, { duration: 340, dampingRatio: 0.85 }, () => {
              recycling.set(-1);
              busy.set(false);
            }),
          );
        },
      ),
    );
  }

  const gesture = Gesture.Pan()
    .enabled(count > 1)
    .activeOffsetX([-14, 14])
    .failOffsetY([-12, 12])
    .onStart(() => {
      const wasRecycling = recycling.get() >= 0;
      cancelAnimation(x);
      if (wasRecycling) {
        recycling.set(-1);
        x.set(0);
      }
      busy.set(false);
      startX.set(x.get());
    })
    .onUpdate((event) => {
      if (!busy.get() && !reduceMotion)
        x.set(startX.get() + event.translationX * 0.85);
    })
    .onEnd((event) => {
      if (busy.get()) return;
      if (shouldCycleFact(event.translationX, event.velocityX, width))
        cycle(event.translationX < 0 ? -1 : 1, event.velocityX);
      else
        x.set(
          withSpring(0, {
            duration: 400,
            dampingRatio: 0.8,
            velocity: event.velocityX,
          }),
        );
    })
    .onFinalize((_event, success) => {
      if (!success && !busy.get())
        x.set(withSpring(0, { duration: 300, dampingRatio: 1 }));
    });

  if (!count) return null;
  return (
    <View
      onLayout={(event) => {
        const nextWidth = event.nativeEvent.layout.width;
        setLayout((previous) =>
          Math.abs(previous.width - nextWidth) < 1
            ? previous
            : { width: nextWidth, heights: {} },
        );
      }}
    >
      <GestureDetector gesture={gesture}>
        <View style={[styles.stack, { height: height + 30 }]}>
          {facts.map((fact, index) => (
            <FactCard
              key={fact.id}
              fact={fact}
              gameId={gameId}
              index={index}
              selected={selected === index}
              motion={{ active, x, recycling, width, count, reduceMotion }}
              measure={(measured) => {
                setLayout((previous) =>
                  Math.abs((previous.heights[fact.id] ?? 0) - measured) < 1
                    ? previous
                    : {
                        ...previous,
                        heights: { ...previous.heights, [fact.id]: measured },
                      },
                );
              }}
            />
          ))}
        </View>
      </GestureDetector>
      <View style={styles.controls}>
        <Text
          style={styles.counter}
          accessibilityLabel={t("Fact {{current}} of {{total}}", {
            current: String(selected + 1),
            total: String(count),
          })}
        >
          {String(selected + 1).padStart(2, "0")} /{" "}
          {String(count).padStart(2, "0")}
        </Text>
        {count > 1 ? (
          <PressableScale
            accessibilityRole="button"
            accessibilityLabel={t("Next fact")}
            onPress={() => scheduleOnUI(cycle, -1, 0, "button")}
            style={styles.next}
          >
            <Text style={styles.nextText}>{t("Swipe for another")}</Text>
            <SymbolView
              name={{ ios: "arrow.right", android: "arrow_forward" }}
              size={17}
              tintColor={colors.text}
            />
          </PressableScale>
        ) : null}
      </View>
      <PressableScale
        accessibilityRole="link"
        onPress={async () => {
          if (gameId) trackLifecycleEvent("game_fact_license_open_requested", { game_id: gameId });
          appHaptics.navigate();
          try {
            const result = await WebBrowser.openBrowserAsync(
              "https://creativecommons.org/licenses/by-sa/4.0/",
            );
            if (gameId) trackLifecycleEvent(result.type === WebBrowser.WebBrowserResultType.LOCKED ? "game_fact_license_open_failed" : "game_fact_license_open_completed", { game_id: gameId, browser_result: result.type });
          } catch {
            if (gameId) trackLifecycleEvent("game_fact_license_open_failed", { game_id: gameId, reason: "browser_error" });
            appHaptics.error();
            Burnt.toast({ preset: "error", title: t("Unable to open link") });
          }
        }}
        style={styles.attribution}
      >
        <Text style={styles.attributionText}>
          {t("AI-adapted from Wikipedia contributors · CC BY-SA 4.0")}
        </Text>
      </PressableScale>
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { marginTop: 12 },
  card: {
    position: "absolute",
    top: 30,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 28,
    borderCurve: "continuous",
    boxShadow: "0 6px 18px rgba(0,0,0,0.22)",
  },
  cardContent: { paddingHorizontal: 24, paddingVertical: 16, gap: 12 },
  eyebrow: { flexDirection: "row", alignItems: "center", gap: 8 },
  eyebrowText: {
    color: colors.success,
    fontSize: 12,
    fontWeight: "600",
    letterSpacing: 0.7,
  },
  factTitle: {
    color: colors.text,
    fontSize: theme.size.xl,
    textAlign: "center",
    fontWeight: "700",
  },
  factText: {
    textAlign: "center",
    color: colors.text,
    opacity: 0.85,
    fontSize: theme.size.lg,
  },
  source: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    alignSelf: "flex-start",
    minHeight: 44,
  },
  sourceText: { fontSize: 12, fontWeight: "500", color: colors.textMuted },
  controls: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 16,
    marginTop: 12,
  },
  counter: {
    color: colors.textMuted,
    fontSize: 12,
    fontVariant: ["tabular-nums"],
    letterSpacing: 1,
  },
  next: {
    minHeight: 44,
    flexShrink: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 6,
    borderRadius: theme.radius.pill,
  },
  nextText: { color: colors.textMuted, fontSize: 13, flexShrink: 1 },
  attribution: {
    minHeight: 44,
    justifyContent: "center",
    alignSelf: "flex-start",
    marginTop: 4,
  },
  attributionText: { color: colors.textMuted, fontSize: 11, lineHeight: 16 },
});
