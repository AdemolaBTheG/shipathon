import { useFocusedAnalyticsEvent } from "@/hooks/use-focused-analytics-event";
import { trackLifecycleEvent } from "@/services/lifecycle-events";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as Burnt from "burnt";
import { useLocalSearchParams, useNavigation, useRouter } from "expo-router";
import { SymbolView } from "expo-symbols";
import { PressableScale } from "pressto";
import { useDeferredValue, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ActivityIndicator,
  FlatList,
  Keyboard,
  type NativeSyntheticEvent,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  type TextInputChangeEventData,
  useWindowDimensions,
  View,
} from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import { useSharedValue } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { SearchBarCommands } from "react-native-screens";

import { RecommendationAvatar } from "@/components/recommendation-avatar";
import { RecommendationGameSummary } from "@/components/recommendation-game-summary";
import { colors, theme } from "@/constants/theme";
import { RECOMMENDATION_NOTE_LIMIT } from "@/lib/game-recommendation";
import { appHaptics } from "@/lib/haptics";
import { createHeaderRightOptions } from "@/lib/header-item-options";
import { getGame } from "@/lib/igdb";
import {
  getRecommendationRecipients,
  type RecommendationRecipient,
  recommendationRecipientsQueryKey,
  sendGameRecommendation,
} from "@/services/game-recommendations";

export default function RecommendGameScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const gameId = Number(id);
  const validGame = Number.isSafeInteger(gameId) && gameId > 0;
  const { i18n, t } = useTranslation();
  const router = useRouter();
  const navigation = useNavigation();
  const queryClient = useQueryClient();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const [layoutWidth, setLayoutWidth] = useState<number | null>(null);
  const [query, setQuery] = useState("");
  const [note, setNote] = useState("");
  const [selectedFriendId, setSelectedFriendId] = useState<string | null>(null);
  const animatedSelectedId = useSharedValue<string | null>(null);
  const searchBarRef = useRef<SearchBarCommands | null>(null);
  const sendLock = useRef(false);
  const normalizedQuery = useDeferredValue(
    query.trim().toLocaleLowerCase(i18n.language),
  );
  const contentWidth = Math.min(width, layoutWidth ?? width);
  const avatarSize = Math.min(
    76,
    ((contentWidth - theme.spacing.md * 2) / 3) * 0.62,
  );

  const gameQuery = useQuery({
    queryKey: ["games", "detail", "websites-v1", gameId],
    queryFn: ({ signal }) => getGame(gameId, { signal }),
    enabled: validGame,
    staleTime: 6 * 60 * 60 * 1_000,
  });
  const recipientsKey = [...recommendationRecipientsQueryKey, gameId];
  const recipientsQuery = useQuery({
    queryKey: recipientsKey,
    queryFn: () => getRecommendationRecipients(gameId),
    enabled: validGame,
    staleTime: 0,
  });
  const recipients = recipientsQuery.data ?? [];
  const selectedFriend = recipients.find(
    (friend) =>
      friend.id === selectedFriendId && friend.availability === "available",
  );
  const visibleRecipients = recipients.filter((friend) =>
    friend.displayName
      .toLocaleLowerCase(i18n.language)
      .includes(normalizedQuery),
  );

  const sendMutation = useMutation({
    mutationFn: sendGameRecommendation,
    retry: false,
    onSuccess: (result, variables) => {
      queryClient.setQueryData<RecommendationRecipient[]>(
        recipientsKey,
        (previous) =>
          previous?.map((friend) =>
            friend.id === variables.friendId
              ? { ...friend, availability: "already-sent" }
              : friend,
          ),
      );
      if (result.alreadySent) appHaptics.selection();
      else appHaptics.shared();
      Burnt.toast({
        title: result.alreadySent
          ? t("Recommendation already sent")
          : t("Sent to {{name}}", {
              name: selectedFriend?.displayName ?? t("Friend"),
            }),
      });
      void queryClient.invalidateQueries({ queryKey: ["badges"] });
      if (navigation.isFocused()) {
        if (result.badgeUnlocks.length) {
          router.replace({ pathname: "/badge-reveal", params: { unlocks: JSON.stringify(result.badgeUnlocks) } });
        } else router.back();
      }
    },
    onError: (error) => {
      console.error("Unable to send game recommendation", error);
      void queryClient.invalidateQueries({ queryKey: recipientsKey });
      appHaptics.error(error);
      Burnt.toast({
        preset: "error",
        title: t("Recommendation not sent"),
        message: t("Please try again. Your note is still here."),
      });
    },
    onSettled: () => {
      sendLock.current = false;
    },
  });
  const canSend = Boolean(
    gameQuery.data && selectedFriend && !sendMutation.isPending,
  );

  useLayoutEffect(() => {
    navigation.setOptions({
      title: t("Recommend a game"),
      gestureEnabled: !sendMutation.isPending,
      headerSearchBarOptions: {
        ref: searchBarRef,
        autoCapitalize: "none",
        placeholder: t("Search friends"),
        placement: "stacked",
        hideWhenScrolling: false,
        hideNavigationBar: false,
        obscureBackground: false,
        tintColor: colors.success,
        onCancelButtonPress: () => setQuery(""),
        onClose: () => setQuery(""),
        onChangeText: (event: NativeSyntheticEvent<TextInputChangeEventData>) =>
          setQuery(event.nativeEvent.text),
      },
      ...createHeaderRightOptions(() => [
        {
          type: "button",
          label: t("Close"),
          icon: { type: "sfSymbol", name: "xmark" },
          accessibilityLabel: t("Close"),
          disabled: sendMutation.isPending,
          onPress: () => {
            trackLifecycleEvent("game_recommendation_composer_cancelled", {
              game_id: gameId,
              has_note: Boolean(note.trim()),
              recipient_selected: Boolean(selectedFriendId),
            });
            appHaptics.dismissed();
            router.back();
          },
        },
      ]),
    });
  }, [
    gameId,
    navigation,
    note,
    router,
    selectedFriendId,
    sendMutation.isPending,
    t,
  ]);

  function selectFriend(friend: RecommendationRecipient) {
    if (sendLock.current || friend.availability !== "available") return;
    if (friend.id === selectedFriendId) return;
    // One shared ID drives every ring, including the previous selection's fade-out.
    trackLifecycleEvent("game_recommendation_recipient_selected", {
      game_id: gameId,
    });
    animatedSelectedId.value = friend.id;
    setSelectedFriendId(friend.id);
    searchBarRef.current?.blur();
    appHaptics.selection();
  }

  function send() {
    if (!canSend || !gameQuery.data || !selectedFriend || sendLock.current)
      return;
    sendLock.current = true;
    appHaptics.primary();
    Keyboard.dismiss();
    sendMutation.mutate({
      game: gameQuery.data,
      friendId: selectedFriend.id,
      note,
    });
  }

  const loading =
    validGame && (recipientsQuery.isPending || gameQuery.isPending);
  const loadError =
    !validGame ||
    recipientsQuery.isError ||
    (!gameQuery.data && gameQuery.isError);
  useFocusedAnalyticsEvent(
    loadError
      ? "game_recommendation_composer_failed"
      : loading
        ? null
        : "game_recommendation_composer_ready",
    String(gameId),
    {
      game_id: validGame ? gameId : undefined,
      recipient_count: recipients.length,
      available_recipient_count: recipients.filter(
        (friend) => friend.availability === "available",
      ).length,
      reason: !validGame
        ? "invalid_game"
        : recipientsQuery.isError
          ? "recipients"
          : gameQuery.isError
            ? "game"
            : undefined,
    },
  );

  return (
    <KeyboardAvoidingView
      automaticOffset
      behavior="padding"
      onLayout={(event) => setLayoutWidth(event.nativeEvent.layout.width)}
      style={styles.screen}
    >
      <FlatList
        data={loadError ? [] : visibleRecipients}
        numColumns={3}
        extraData={{ selectedFriendId, isSending: sendMutation.isPending }}
        keyExtractor={(item) => item.id}
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={styles.gridContent}
        columnWrapperStyle={styles.gridRow}
        style={styles.grid}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        ListHeaderComponent={
          gameQuery.data ? (
            <View style={styles.gameHeader}>
              <RecommendationGameSummary game={gameQuery.data} />
              <Text style={styles.sectionTitle}>{t("Choose a friend")}</Text>
            </View>
          ) : null
        }
        renderItem={({ item }) => (
          <RecommendationAvatar
            recipient={item}
            avatarSize={avatarSize}
            selected={selectedFriendId === item.id}
            selectedId={animatedSelectedId}
            disabled={sendMutation.isPending}
            onSelect={selectFriend}
          />
        )}
        ListEmptyComponent={
          <View style={styles.empty}>
            {loading ? (
              <ActivityIndicator color={colors.text} />
            ) : (
              <>
                <SymbolView
                  name={{
                    ios: loadError ? "exclamationmark.triangle" : "person.2",
                    android: loadError ? "warning" : "group",
                  }}
                  size={32}
                  tintColor={colors.textMuted}
                />
                <Text style={styles.emptyTitle}>
                  {loadError
                    ? t("Couldn't load recommendations")
                    : normalizedQuery
                      ? t("No people found")
                      : t("No friends yet")}
                </Text>
                <Text style={styles.hint}>
                  {loadError
                    ? t("Try again in a moment.")
                    : normalizedQuery
                      ? t("Try another name.")
                      : t("Invite a friend to send them your next great game.")}
                </Text>
                {loadError && validGame ? (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => {
                      appHaptics.primary();
                      trackLifecycleEvent(
                        "game_recommendation_composer_retried",
                        { game_id: gameId },
                      );
                      void recipientsQuery.refetch();
                      void gameQuery.refetch();
                    }}
                    style={styles.emptyAction}
                  >
                    <Text style={styles.emptyActionText}>{t("Try again")}</Text>
                  </Pressable>
                ) : !loadError && !normalizedQuery ? (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => {
                      appHaptics.navigate();
                      trackLifecycleEvent("invite_opened", {
                        source: "recommendation",
                      });
                      router.replace("/share");
                    }}
                    style={styles.emptyAction}
                  >
                    <Text style={styles.emptyActionText}>
                      {t("Invite friends")}
                    </Text>
                  </Pressable>
                ) : null}
              </>
            )}
          </View>
        }
      />

      <View
        style={[
          styles.footer,
          { paddingBottom: Math.max(insets.bottom, theme.spacing.md) },
        ]}
      >
        <TextInput
          accessibilityLabel={t("Why they'll like it (optional)")}
          placeholder={t("Why they'll like it (optional)")}
          placeholderTextColor={colors.textMuted}
          selectionColor={colors.success}
          value={note}
          onChangeText={setNote}
          maxLength={RECOMMENDATION_NOTE_LIMIT}
          multiline
          editable={!sendMutation.isPending}
          onFocus={() => searchBarRef.current?.blur()}
          style={[styles.note, { maxHeight: height * 0.13 }]}
        />
        {note.length > RECOMMENDATION_NOTE_LIMIT * 0.8 ? (
          <Text style={styles.noteCount}>
            {note.length}/{RECOMMENDATION_NOTE_LIMIT}
          </Text>
        ) : null}
        <PressableScale
          accessibilityRole="button"
          accessibilityState={{
            disabled: !canSend,
            busy: sendMutation.isPending,
          }}
          disabled={!canSend}
          onPress={send}
          style={[styles.send, !canSend && styles.sendDisabled]}
        >
          {sendMutation.isPending ? (
            <ActivityIndicator
              accessibilityLabel={t("Sending recommendation")}
              color={colors.background}
            />
          ) : (
            <Text numberOfLines={2} style={styles.sendLabel}>
              {selectedFriend
                ? t("Send to {{name}}", { name: selectedFriend.displayName })
                : t("Choose a friend")}
            </Text>
          )}
        </PressableScale>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { backgroundColor: colors.background, flex: 1 },
  grid: { flex: 1, minHeight: 0, overflow: "hidden" },
  gridContent: {
    paddingHorizontal: theme.spacing.md,
    paddingBottom: theme.spacing.md,
  },
  gridRow: { alignItems: "flex-start", marginBottom: theme.spacing.sm },
  gameHeader: {
    paddingTop: theme.spacing.md,
    gap: theme.spacing.lg,
    paddingBottom: theme.spacing.sm,
  },
  sectionTitle: {
    color: colors.textMuted,
    fontSize: theme.size.md,
    fontWeight: "600",
  },
  footer: {
    flexShrink: 0,
    backgroundColor: colors.background,
    padding: theme.spacing.md,
    gap: theme.spacing.md,
    borderTopColor: colors.border,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  note: {
    color: colors.text,
    fontSize: theme.size.md,
    backgroundColor: colors.surface,
    borderRadius: theme.radius.md,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: 14,
    minHeight: 48,
    textAlignVertical: "top",
  },
  noteCount: {
    color: colors.textMuted,
    textAlign: "right",
    fontSize: theme.size.sm,
    fontVariant: ["tabular-nums"],
  },
  send: {
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.primary,
    borderRadius: theme.radius.pill,
    minHeight: 52,
    paddingVertical: theme.spacing.md,
    paddingHorizontal: theme.spacing.md,
  },
  sendLabel: {
    color: colors.background,
    fontWeight: "700",
    fontSize: theme.size.lg,
    textAlign: "center",
  },
  sendDisabled: { opacity: 0.35 },
  pressed: { opacity: 0.7 },
  empty: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    gap: theme.spacing.sm,
    paddingVertical: theme.spacing.lg,
  },
  emptyTitle: {
    color: colors.text,
    fontSize: theme.size.lg,
    fontWeight: "600",
    textAlign: "center",
  },
  hint: {
    color: colors.textMuted,
    fontSize: theme.size.md,
    textAlign: "center",
  },
  emptyAction: { padding: theme.spacing.md },
  emptyActionText: {
    color: colors.success,
    fontSize: theme.size.md,
    fontWeight: "600",
  },
});
