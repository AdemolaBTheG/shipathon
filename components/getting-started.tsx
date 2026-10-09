import { useCallback, useEffect, useState, type ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import Storage from "expo-sqlite/kv-store";
import { PressableScale } from "pressto";
import { SymbolView } from "expo-symbols";
import { useTranslation } from "react-i18next";
import { colors } from "@/constants/theme";
import { getBacklog } from "@/db/repository";
import { homeQuickWinsBacklogQueryKey } from "@/hooks/use-quick-win-games";
import { friendsQueryKey, getFriends } from "@/services/sharing";
import { isPreviewFriend } from "@/constants/friend-preview";
import { appHaptics } from "@/lib/haptics";

type SetupState = { dismissed?: boolean; saved?: boolean; played?: boolean; friend?: boolean; skippedFriend?: boolean };
const KEY = "joylogue.getting-started.v1";
export function GettingStarted({ children, emptyPick }: { children: ReactNode; emptyPick: boolean }) {
  const { t } = useTranslation();
  const router = useRouter();
  const [setup, setSetup] = useState<SetupState | null>(null);
  const backlog = useQuery({ queryKey: homeQuickWinsBacklogQueryKey, queryFn: getBacklog });
  const friends = useQuery({ queryKey: friendsQueryKey, queryFn: getFriends, enabled: setup !== null && !setup.dismissed });
  useEffect(() => { let active = true; void Storage.getItem(KEY).then(value => {
    if (active) { try { setSetup(value ? JSON.parse(value) : {}); } catch { setSetup({}); } }
  }).catch(() => { if (active) setSetup({}); }); return () => { active = false; }; }, []);
  const { refetch: refreshBacklog } = backlog;
  const { refetch: refreshFriends } = friends;
  useFocusEffect(useCallback(() => { void refreshBacklog(); if (setup && !setup.dismissed) void refreshFriends(); }, [refreshBacklog, refreshFriends, setup?.dismissed, setup === null]));
  const saved = Boolean(setup?.saved || backlog.data?.length);
  const played = Boolean(setup?.played || backlog.data?.some(game => game.backlog.status === "playing" || game.backlog.status === "completed" || game.backlog.startedAt));
  const friend = Boolean(setup?.friend || friends.data?.some(person => !isPreviewFriend(person.id)));
  useEffect(() => {
    if (!setup) return;
    const next = { ...setup, saved, played, friend, dismissed: setup.dismissed || (saved && played && (friend || setup.skippedFriend)) };
    if (JSON.stringify(next) !== JSON.stringify(setup)) setSetup(next);
  }, [saved, played, friend, setup]);
  useEffect(() => { if (setup) void Storage.setItem(KEY, JSON.stringify(setup)).catch(() => {}); }, [setup]);
  if (!setup || !backlog.data || setup.dismissed) return <>{children}</>;
  const done = [saved, played, friend || Boolean(setup.skippedFriend)];
  const titles = [t("Save your first game"), t("Pick what you’re playing"), t("Find a friend")];
  function openStep(index: number) {
    appHaptics.navigate();
    router.push(index === 0 ? "/add" : index === 1 ? { pathname: "/status/[status]", params: { status: "want-to-play" } } : "/(tabs)/(shared)");
  }
  return <>
    {!emptyPick ? children : null}
    <View style={styles.section}>
      <View style={styles.header}>
        <Text style={styles.title}>{t("Get started")}</Text>
        <PressableScale hitSlop={4} accessibilityRole="button" onPress={() => { appHaptics.dismissed(); setSetup({ ...setup, dismissed: true }); }} style={styles.hide}>
          <Text style={styles.hideText}>{t("Hide")}</Text>
        </PressableScale>
      </View>
      <View style={styles.card}>
        {titles.map((title, index) => <View key={index}>
          <PressableScale hitSlop={4} accessibilityRole="button" accessibilityState={{ disabled: done[index] }} disabled={done[index]} onPress={() => openStep(index)} style={styles.row}>
            <SymbolView name={done[index] ? { ios: "checkmark.circle.fill", android: "check_circle" } : { ios: "circle", android: "radio_button_unchecked" }} size={27} tintColor={done[index] ? colors.success : colors.textMuted} />
            <View style={styles.copy}>
              <Text style={[styles.stepTitle, done[index] && styles.completed]}>{title}</Text>
              {index === 2 && !done[index] ? <Text style={styles.optional}>{t("Optional")}</Text> : null}
            </View>
            {!done[index] ? <SymbolView name={{ ios: "chevron.right", android: "chevron_right" }} size={17} tintColor={colors.textMuted} /> : null}
          </PressableScale>
          {index === 2 && !done[index] && saved && played ? <PressableScale hitSlop={4} accessibilityRole="button" onPress={() => { appHaptics.dismissed(); setSetup({ ...setup, skippedFriend: true }); }} style={styles.skip}>
            <Text style={styles.hideText}>{t("Skip for now")}</Text>
          </PressableScale> : null}
        </View>)}
      </View>
    </View>
  </>;
}
const styles = StyleSheet.create({
  section: { marginTop: 20, marginBottom: 8 },
  header: { flexDirection: "row", alignItems: "center", marginBottom: 10 },
  title: { flex: 1, color: colors.text, fontSize: 22, fontWeight: "700" },
  hide: { paddingVertical: 8, paddingLeft: 16, justifyContent: "center" },
  hideText: { color: colors.textMuted, fontSize: 14, fontWeight: "600" },
  card: { backgroundColor: colors.surface, borderRadius: 24, paddingHorizontal: 18, paddingVertical: 8 },
  row: { flexDirection: "row", alignItems: "center", gap: 14, paddingVertical: 6 },
  copy: { flex: 1, gap: 3 },
  stepTitle: { color: colors.text, fontSize: 16, fontWeight: "600" },
  completed: { color: colors.textMuted, textDecorationLine: "line-through" },
  optional: { color: colors.textMuted, fontSize: 12 },
  skip: { paddingVertical: 8, paddingLeft: 41, justifyContent: "center" },
});
