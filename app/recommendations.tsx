import { createHeaderRightOptions } from "@/lib/header-item-options";
import { appHaptics } from "@/lib/haptics";
import { useCallback } from "react";
import { ActivityIndicator, FlatList, StyleSheet, Text, View } from "react-native";
import { Stack, useFocusEffect, useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { PressableScale } from "pressto";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { IncomingRecommendationCard } from "@/components/incoming-recommendation-card";
import { getIncomingGameRecommendations, incomingRecommendationsQueryKey } from "@/services/game-recommendations";
import { getBacklog } from "@/db/repository";
import { isPreviewRecommendation } from "@/constants/recommendation-preview";
import { colors } from "@/constants/theme";

export default function RecommendationsScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const inbox = useQuery({ queryKey: incomingRecommendationsQueryKey, queryFn: getIncomingGameRecommendations });
  const backlog = useQuery({ queryKey: ["recommendation-backlog"], queryFn: getBacklog });
  const { refetch: refreshInbox } = inbox;
  const { refetch: refreshBacklog } = backlog;
  const refresh = useCallback(() => { void refreshInbox(); void refreshBacklog(); }, [refreshInbox, refreshBacklog]);
  useFocusEffect(refresh);
  const tracked = new Set(backlog.data?.map(game => game.igdbId));
  return <View style={styles.screen}>
    <Stack.Screen options={{
      title: t("Recommended by friends"),
      ...createHeaderRightOptions(() => [{
        type: "button", label: t("Close"), accessibilityLabel: t("Close"),
        icon: { type: "sfSymbol", name: "xmark" },
        onPress: () => { appHaptics.dismissed(); router.back(); },
      }]),
    }} />
    <FlatList data={inbox.data ?? []} keyExtractor={item => item.id} contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 24, gap: 16 }}
      refreshing={inbox.isRefetching || backlog.isRefetching} onRefresh={refresh}
      renderItem={({ item }) => <IncomingRecommendationCard recommendation={item} alreadyTracked={!isPreviewRecommendation(item.id) && tracked.has(item.game.id)} />}
      ListHeaderComponent={inbox.isError || backlog.isError ? <PressableScale onPress={() => { appHaptics.primary(); refresh(); }} accessibilityRole="button" style={styles.state}><Text style={styles.text}>{t("Please try again in a moment.")} {t("Retry")}</Text></PressableScale> : null}
      ListEmptyComponent={inbox.isPending ? <ActivityIndicator color={colors.primary} style={styles.state} /> : !inbox.isError ? <Text style={[styles.text, styles.state]}>{t("No recommendations yet")}</Text> : null}
    />
  </View>;
}
const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  state: { padding: 24, minHeight: 44 },
  text: { color: colors.textMuted, textAlign: "center", fontSize: 16 },
});
