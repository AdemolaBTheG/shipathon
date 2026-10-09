import { Image } from "expo-image";
import { Link } from "expo-router";
import { SymbolView } from "expo-symbols";
import { PressableScale } from "pressto";
import { StyleSheet, Text, View } from "react-native";
import { useTranslation } from "react-i18next";
import { colors } from "@/constants/theme";
import { appHaptics } from "@/lib/haptics";

export function GameRecommendationSource({ value }: { value: string | null }) {
  const { t } = useTranslation();
  let source: { senderId: string; name: string; avatarUrl?: string; note?: string };
  try {
    source = JSON.parse(value ?? "null");
    if (!source || typeof source.senderId !== "string" || typeof source.name !== "string") return null;
  } catch { return null; }
  return <View style={styles.section}>
    <Link href={{ pathname: "/friend/[id]", params: { id: source.senderId } }} asChild onPress={appHaptics.navigate}>
      <PressableScale accessibilityRole="link" style={styles.identity}>
        <View style={styles.avatar}>{source.avatarUrl ? <Image source={source.avatarUrl} style={StyleSheet.absoluteFill} contentFit="cover" /> : <Text style={styles.initial}>{source.name.charAt(0).toUpperCase()}</Text>}</View>
        <Text style={styles.label}>{t("Recommended by {{name}}", { name: source.name })}</Text>
        <SymbolView name={{ ios: "chevron.right", android: "chevron_right" }} size={14} tintColor={colors.textMuted} />
      </PressableScale>
    </Link>
    {typeof source.note === "string" && source.note.trim() ? <Text style={styles.note}>{source.note}</Text> : null}
  </View>;
}
const styles = StyleSheet.create({
  section: { marginTop: 20, paddingBottom: 16, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  identity: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 44 },
  avatar: { width: 32, height: 32, borderRadius: 16, overflow: "hidden", backgroundColor: colors.surface, alignItems: "center", justifyContent: "center" },
  initial: { color: colors.text, fontWeight: "600" },
  label: { color: colors.text, fontSize: 14, fontWeight: "600", flex: 1 },
  note: { marginLeft: 42, marginTop: 4, color: colors.textMuted, fontSize: 14, lineHeight: 21 },
});
