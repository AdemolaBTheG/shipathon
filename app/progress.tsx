import * as Burnt from "burnt";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { trackLifecycleEvent } from "@/services/lifecycle-events";
import { useTranslation } from "react-i18next";

import { ProgressArc } from "@/components/progress-arc";
import { Text } from "@/components/Themed";
import { colors } from "@/constants/theme";
import {
  getBacklog,
  updateBacklogProgress,
  updateBacklogStatus,
} from "@/db/repository";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { appHaptics } from "@/lib/haptics";

export default function ProgressScreen() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const gameId = Number(id);
  const hasValidGameId = Number.isInteger(gameId);
  const { width } = useWindowDimensions();
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const savingRef = useRef(false);
  const insets = useSafeAreaInsets();
  useEffect(() => {
    let active = true;
    if (!hasValidGameId) return () => undefined;

    void getBacklog()
      .then((backlog) => {
        if (!active) return;

        const savedGame = backlog.find((item) => item.igdbId === gameId);
        if (!savedGame) {
          trackLifecycleEvent("progress_load_failed", { game_id: gameId, reason: "not_saved" });
          router.back();
          return;
        }

        setProgress(savedGame.backlog.progressCurrent);
      })
      .catch(() => {
        if (active) {
          trackLifecycleEvent("progress_load_failed", { game_id: gameId, reason: "read_failed" });
          setError(t("Unable to load progress"));
        }
      });

    return () => {
      active = false;
    };
  }, [gameId, hasValidGameId, t]);

  async function handleCommit(nextProgress: number) {
    if (savingRef.current || nextProgress === progress) return;

    savingRef.current = true;
    setIsSaving(true);
    trackLifecycleEvent("progress_save_requested", { game_id: gameId, progress: nextProgress });
    const previousProgress = progress;
    setProgress(nextProgress);

    try {
      await updateBacklogProgress(gameId, nextProgress);
      appHaptics.progressSaved();

      if (
        previousProgress !== null &&
        previousProgress < 100 &&
        nextProgress === 100
      ) {
        promptToMarkCompleted();
      }
    } catch (progressError) {
      trackLifecycleEvent("progress_save_failed", { game_id: gameId });
      setProgress(previousProgress);
      appHaptics.error(progressError);
      Burnt.toast({
        preset: "error",
        title:
          progressError instanceof Error
            ? progressError.message
            : t("Unable to save progress"),
      });
    } finally {
      savingRef.current = false;
      setIsSaving(false);
    }
  }

  function promptToMarkCompleted() {
    trackLifecycleEvent("completion_prompt_viewed", { game_id: gameId, source: "progress" });
    Alert.alert(t("Mark as completed?"), t("You have reached 100% progress."), [
      { style: "cancel", text: t("Not yet"), onPress: () => trackLifecycleEvent("completion_prompt_responded", { game_id: gameId, action: "defer" }) },
      {
        text: t("Mark completed"),
        onPress: () => void handleMarkCompleted(),
      },
    ]);
  }

  async function handleMarkCompleted() {
    trackLifecycleEvent("completion_prompt_responded", { game_id: gameId, action: "complete" });
    try {
      const updatedItem = await updateBacklogStatus(gameId, "completed");
      if (!updatedItem) throw new Error(t("Unable to complete game"));

      appHaptics.completed();
      promptToRate();
    } catch (completionError) {
      trackLifecycleEvent("completion_save_failed", { game_id: gameId, source: "progress" });
      appHaptics.error(completionError);
      Burnt.toast({
        preset: "error",
        title:
          completionError instanceof Error
            ? completionError.message
            : t("Unable to complete game"),
      });
    }
  }

  function promptToRate() {
    trackLifecycleEvent("rating_prompt_viewed", { game_id: gameId, source: "completion" });
    Alert.alert(t("Game completed"), t("Would you like to rate it?"), [
      {
        style: "cancel",
        text: t("Not now"),
        onPress: () => {
          trackLifecycleEvent("rating_prompt_responded", { game_id: gameId, action: "defer" });
          router.back();
        },
      },
      {
        text: t("Rate game"),
        onPress: () => {
          trackLifecycleEvent("rating_prompt_responded", { game_id: gameId, action: "rate" });
          appHaptics.navigate();
          router.replace({
            pathname: "/rating",
            params: { id: String(gameId) },
          });
        },
      },
    ]);
  }

  const arcSize = Math.min(380, width - 24);

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <Stack.Screen options={{ title: t("Progress") }} />
      {error ? (
        <Text selectable style={styles.error}>
          {error}
        </Text>
      ) : progress === null ? (
        <ActivityIndicator color={colors.primary} />
      ) : (
        <ProgressArc
          disabled={isSaving}
          initialValue={progress}
          key={progress}
          onCommit={(value) => void handleCommit(value)}
          size={arcSize}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: "center",
    flex: 1,
    justifyContent: "center",
    padding: 12,
  },
  error: {
    color: colors.danger,
  },
});
