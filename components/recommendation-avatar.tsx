import { Image } from "expo-image";
import { SymbolView } from "expo-symbols";
import { useTranslation } from "react-i18next";
import { Pressable, StyleSheet, Text, View } from "react-native";
import Animated, {
  interpolateColor,
  type SharedValue,
  useAnimatedStyle,
  useDerivedValue,
  useReducedMotion,
  withTiming,
} from "react-native-reanimated";

import { colors, theme } from "@/constants/theme";
import type { RecommendationRecipient } from "@/services/game-recommendations";

type Props = {
  recipient: RecommendationRecipient;
  avatarSize: number;
  selected: boolean;
  selectedId: SharedValue<string | null>;
  disabled: boolean;
  onSelect: (recipient: RecommendationRecipient) => void;
};

export function RecommendationAvatar({
  recipient,
  avatarSize,
  selected,
  selectedId,
  disabled,
  onSelect,
}: Props) {
  const { t } = useTranslation();
  const reduceMotion = useReducedMotion();
  const available = recipient.availability === "available";
  const selectionProgress = useDerivedValue(() =>
    withTiming(available && selectedId.value === recipient.id ? 1 : 0, {
      duration: reduceMotion ? 0 : 180,
    }),
  );
  const ringStyle = useAnimatedStyle(() => ({
    borderColor: interpolateColor(
      selectionProgress.value,
      [0, 1],
      ["rgba(100, 255, 218, 0)", colors.success],
    ),
  }));
  const checkStyle = useAnimatedStyle(() => ({
    opacity: selectionProgress.value,
  }));
  const badgeSize = avatarSize * 0.32;

  return (
    <Pressable
      accessibilityLabel={recipient.displayName}
      accessibilityHint={
        recipient.availability === "already-sent"
          ? t("Recommendation already sent")
          : recipient.availability === "already-tracking"
            ? t("Already tracking")
            : undefined
      }
      accessibilityRole="radio"
      accessibilityState={{
        checked: selected && available,
        disabled: disabled || !available,
      }}
      disabled={disabled || !available}
      onPress={() => onSelect(recipient)}
      style={({ pressed }) => [
        styles.cell,
        !available && styles.unavailable,
        pressed && styles.pressed,
      ]}
    >
      <Animated.View
        style={[
          styles.ring,
          { width: avatarSize, aspectRatio: 1, borderRadius: avatarSize / 2 },
          ringStyle,
        ]}
      >
        <View style={styles.avatar}>
          {recipient.avatarUrl ? (
            <Image
              source={recipient.avatarUrl}
              contentFit="cover"
              style={StyleSheet.absoluteFill}
            />
          ) : (
            <Text style={[styles.initial, { fontSize: avatarSize * 0.36 }]}>
              {recipient.displayName.trim().charAt(0).toUpperCase() || "J"}
            </Text>
          )}
        </View>
        <Animated.View
          pointerEvents="none"
          style={[
            styles.check,
            {
              width: badgeSize,
              height: badgeSize,
              borderRadius: badgeSize / 2,
            },
            checkStyle,
          ]}
        >
          <SymbolView
            name={{ ios: "checkmark", android: "check" }}
            size={badgeSize * 0.56}
            weight="bold"
            tintColor={colors.background}
          />
        </Animated.View>
      </Animated.View>
      <Text numberOfLines={2} style={styles.name}>
        {recipient.displayName}
      </Text>
      {!available ? (
        <Text style={styles.status}>
          {recipient.availability === "already-sent"
            ? t("Sent")
            : t("Already tracking")}
        </Text>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  cell: {
    flex: 1 / 3,
    alignItems: "center",
    paddingHorizontal: theme.spacing.xs,
    paddingVertical: theme.spacing.sm,
    gap: theme.spacing.xs,
  },
  ring: { borderWidth: 2.5, padding: 3 },
  avatar: {
    flex: 1,
    borderRadius: theme.radius.pill,
    backgroundColor: colors.surfaceMuted,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  initial: { color: colors.text, fontWeight: "700" },
  check: {
    position: "absolute",
    bottom: -1,
    right: -1,
    borderColor: colors.background,
    borderWidth: 2,
    backgroundColor: colors.success,
    alignItems: "center",
    justifyContent: "center",
  },
  name: {
    color: colors.text,
    fontSize: theme.size.md,
    fontWeight: "500",
    textAlign: "center",
    marginTop: theme.spacing.xs,
  },
  status: {
    color: colors.textMuted,
    fontSize: theme.size.sm,
    textAlign: "center",
  },
  unavailable: { opacity: 0.45 },
  pressed: { opacity: 0.65 },
});
