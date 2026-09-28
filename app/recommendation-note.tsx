import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useFocusedAnalyticsEvent } from "@/hooks/use-focused-analytics-event";
import { isPreviewRecommendation } from "@/constants/recommendation-preview";
import { useLocalSearchParams, useNavigation, useRouter } from "expo-router";
import { useHeaderHeight } from "expo-router/react-navigation";
import { PressableScale } from "pressto";
import { useLayoutEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { colors, theme } from "@/constants/theme";
import { appHaptics } from "@/lib/haptics";
import { createHeaderRightOptions } from "@/lib/header-item-options";
import {
  getIncomingGameRecommendations,
  type IncomingGameRecommendation,
  incomingRecommendationsQueryKey,
  recommendationNoteQueryKey,
} from "@/services/game-recommendations";

export default function RecommendationNoteScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { t } = useTranslation();
  const router = useRouter();
  const navigation = useNavigation();
  const queryClient = useQueryClient();
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const headerHeight = useHeaderHeight();
  const [contentHeight, setContentHeight] = useState(0);
  const query = useQuery({
    queryKey: [...recommendationNoteQueryKey, id],
    queryFn: async () =>
      (await getIncomingGameRecommendations()).find((item) => item.id === id) ??
      null,
    initialData: () =>
      queryClient
        .getQueryData<IncomingGameRecommendation[]>(
          incomingRecommendationsQueryKey,
        )
        ?.find((item) => item.id === id),
    enabled: Boolean(id),
    staleTime: Infinity,
  });
  const recommendation = query.data;
  useFocusedAnalyticsEvent(
    recommendation ? "game_recommendation_note_viewed" : query.isError ? "game_recommendation_note_failed" : !id || !query.isPending ? "game_recommendation_note_unavailable" : null,
    id ?? "missing",
    { game_id: recommendation?.game.id, has_note: Boolean(recommendation?.note) },
    !id || !isPreviewRecommendation(id),
  );

  useLayoutEffect(() => {
    navigation.setOptions({
      title: t("Recommendation"),
      ...createHeaderRightOptions(() => [
        {
          type: "button",
          label: t("Close"),
          icon: { type: "sfSymbol", name: "xmark" },
          accessibilityLabel: t("Close"),
          onPress: () => {
            appHaptics.dismissed();
            router.back();
          },
        },
      ]),
    });
  }, [navigation, router, t]);

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      onContentSizeChange={(_, nextHeight) => setContentHeight(nextHeight)}
      style={{
        height: Math.min(
          height * 0.75,
          (contentHeight || height * 0.35) + headerHeight,
        ),
      }}
      contentContainerStyle={[
        styles.content,
        { paddingBottom: Math.max(insets.bottom, theme.spacing.lg) },
      ]}
    >
      {recommendation ? (
        <Text selectable style={styles.note}>
          {recommendation.note}
        </Text>
      ) : query.isPending && id ? (
        <ActivityIndicator color={colors.text} />
      ) : (
        <View style={styles.empty}>
          <Text style={styles.message}>
            {query.isError
              ? t("Couldn't load recommendations")
              : t("This recommendation is no longer available.")}
          </Text>
          {query.isError ? (
            <PressableScale
              accessibilityRole="button"
              onPress={() => {
                appHaptics.primary();
                void query.refetch();
              }}
              style={styles.retry}
            >
              <Text style={styles.retryLabel}>{t("Try again")}</Text>
            </PressableScale>
          ) : null}
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: theme.spacing.lg },
  message: { color: colors.textMuted, fontSize: theme.size.lg },
  note: { color: colors.text, fontSize: 18, lineHeight: 28 },
  empty: { alignItems: "center", gap: theme.spacing.md },
  retry: { padding: theme.spacing.md },
  retryLabel: { color: colors.success, fontSize: theme.size.lg },
});
