import { trackLifecycleEvent } from "@/services/lifecycle-events";
import { BacklogSaveCancelledError } from "@/lib/backlog-save-limit";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import * as Burnt from "burnt";
import { Image } from "expo-image";
import { Link, useRouter } from "expo-router";
import { SymbolView } from "expo-symbols";
import { PressableScale } from "pressto";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useReducedMotion } from "react-native-reanimated";

import { RecommendationGameSummary } from "@/components/recommendation-game-summary";
import { isPreviewRecommendation } from "@/constants/recommendation-preview";
import { colors, theme } from "@/constants/theme";
import { appHaptics } from "@/lib/haptics";
import {
  type IncomingGameRecommendation,
  incomingRecommendationsQueryKey,
  recommendationRecipientsQueryKey,
  recommendationNoteQueryKey,
  respondToGameRecommendation,
} from "@/services/game-recommendations";

export function IncomingRecommendationCard({
  recommendation,
  alreadyTracked,
}: {
  recommendation: IncomingGameRecommendation;
  alreadyTracked: boolean;
}) {
  const { t } = useTranslation();
  const [noteTruncated, setNoteTruncated] = useState(false);
  const reducedMotion = useReducedMotion();
  const ActionPressable = reducedMotion ? Pressable : PressableScale;
  const queryClient = useQueryClient();
  const router = useRouter();
  const responseLock = useRef(false);
  const mutation = useMutation({
    mutationFn: respondToGameRecommendation,
    retry: false,
    onSuccess: (result, variables) => {
      queryClient.setQueryData<IncomingGameRecommendation[]>(
        incomingRecommendationsQueryKey,
        (previous) => previous?.filter((item) => item.id !== recommendation.id),
      );
      void queryClient.invalidateQueries({
        queryKey: incomingRecommendationsQueryKey,
      });
      if (!variables.accept) appHaptics.dismissed();
      else if (result.added) appHaptics.saved();
      else appHaptics.selection();
      if (isPreviewRecommendation(recommendation.id)) {
        Burnt.toast({
          title: variables.accept
            ? t("Demo recommendation accepted")
            : t("Demo recommendation dismissed"),
          message: t("Demo only. Your backlog stays unchanged."),
        });
        return;
      }
      void queryClient.invalidateQueries({
        queryKey: recommendationRecipientsQueryKey,
      });
      void queryClient.invalidateQueries({
        queryKey: ["recommendation-backlog"],
      });
      if (variables.accept) {
        Burnt.toast({
          title: result.added
            ? t("Added to Want to Play")
            : t("Already in your backlog"),
        });
      }
    },
    onError: (error) => {
      if (error instanceof BacklogSaveCancelledError) return;
      console.error("Unable to respond to game recommendation", error);
      void queryClient.invalidateQueries({
        queryKey: ["recommendation-backlog"],
      });
      appHaptics.error(error);
      Burnt.toast({
        preset: "error",
        title: t("Couldn't update recommendation"),
        message: t("Please try again in a moment."),
      });
    },
    onSettled: () => {
      responseLock.current = false;
    },
  });

  function respond(accept: boolean) {
    if (responseLock.current) return;
    responseLock.current = true;
    if (accept) appHaptics.primary();
    mutation.mutate({ accept, recommendationId: recommendation.id });
  }

  return (
    <View style={styles.card}>
      <View style={styles.senderRow}>
        <View style={styles.avatar}>
          {recommendation.sender.avatarUrl ? (
            <Image
              source={recommendation.sender.avatarUrl}
              contentFit="cover"
              style={StyleSheet.absoluteFill}
            />
          ) : (
            <Text style={styles.initial}>
              {recommendation.sender.displayName.charAt(0).toUpperCase()}
            </Text>
          )}
        </View>
        <Text style={styles.sender}>
          {t("{{name}} recommends", {
            name: recommendation.sender.displayName,
          })}
        </Text>
        <ActionPressable
          accessibilityLabel={t("Dismiss recommendation")}
          accessibilityRole="button"
          disabled={mutation.isPending}
          onPress={() => respond(false)}
          style={styles.dismiss}
        >
          <SymbolView
            name={{ ios: "xmark", android: "close" }}
            size={15}
            tintColor={colors.textMuted}
          />
        </ActionPressable>
      </View>
      <Link
        href={{
          pathname: "/game/[id]",
          params: { id: String(recommendation.game.id) },
        }}
        asChild
      >
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            if (!isPreviewRecommendation(recommendation.id)) trackLifecycleEvent("game_recommendation_detail_opened", { game_id: recommendation.game.id });
            appHaptics.navigate();
          }}
          accessibilityLabel={t("View {{name}}", {
            name: recommendation.game.name,
          })}
        >
          <RecommendationGameSummary
            game={recommendation.game}
            zoomCover={!reducedMotion}
          />
        </Pressable>
      </Link>
      {recommendation.note ? <View style={styles.noteArea}>
        {recommendation.note ? (
          <>
            <Text
              accessible={false}
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
              pointerEvents="none"
              style={[styles.note, styles.noteMeasurement]}
              onTextLayout={event => setNoteTruncated(event.nativeEvent.lines.length > 3)}
            >{recommendation.note}</Text>
            <Text numberOfLines={3} style={styles.note}>
              {recommendation.note}
            </Text>
            {noteTruncated ? <ActionPressable
              accessibilityRole="button"
              onPress={() => {
                appHaptics.navigate();
                if (!isPreviewRecommendation(recommendation.id)) trackLifecycleEvent("game_recommendation_note_opened", { game_id: recommendation.game.id });
                // Keep the private note out of navigation URLs and analytics parameters.
                queryClient.setQueryData(
                  [...recommendationNoteQueryKey, recommendation.id],
                  recommendation,
                );
                router.push({
                  pathname: "/recommendation-note",
                  params: { id: recommendation.id },
                });
              }}
              style={styles.readMore}
            >
              <Text style={styles.readMoreLabel}>{t("Read more")}</Text>
            </ActionPressable> : null}
          </>
        ) : null}
      </View> : null}
      <ActionPressable
        accessibilityRole="button"
        accessibilityState={{
          disabled: mutation.isPending,
          busy: mutation.isPending,
        }}
        disabled={mutation.isPending}
        onPress={() => respond(true)}
        style={[styles.accept, mutation.isPending && styles.pressed]}
      >
        {mutation.isPending ? (
          <ActivityIndicator color={colors.background} />
        ) : (
          <Text style={styles.acceptLabel}>
            {alreadyTracked
              ? t("Already in your backlog")
              : t("Add to Want to Play")}
          </Text>
        )}
      </ActionPressable>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: theme.radius.lg,
    borderCurve: "continuous",
    padding: theme.spacing.md,
    gap: theme.spacing.md,
  },
  senderRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing.sm,
  },
  avatar: {
    width: 28,
    aspectRatio: 1,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.surfaceMuted,
    overflow: "hidden",
  },
  initial: { color: colors.text, fontSize: theme.size.sm, fontWeight: "600" },
  sender: {
    flex: 1,
    color: colors.textMuted,
    fontSize: theme.size.md,
    fontWeight: "500",
  },
  dismiss: {
    alignItems: "center",
    justifyContent: "center",
    minWidth: 44,
    minHeight: 44,
    margin: -8,
  },
  note: { color: colors.text, fontSize: theme.size.md, lineHeight: 21 },
  noteArea: { position: "relative" },
  noteMeasurement: { position: "absolute", left: 0, right: 0, top: 0, opacity: 0 },
  readMore: {
    alignSelf: "flex-start",
    minHeight: 44,
    justifyContent: "center",
  },
  readMoreLabel: {
    color: colors.textMuted,
    fontSize: theme.size.sm,
    fontWeight: "600",
  },
  accept: {
    minHeight: 44,
    padding: theme.spacing.sm,
    borderRadius: theme.radius.pill,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.primary,
  },
  acceptLabel: {
    color: colors.background,
    fontSize: theme.size.md,
    fontWeight: "700",
    textAlign: "center",
  },
  pressed: { opacity: 0.65 },
});
