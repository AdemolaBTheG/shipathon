import { Text } from "react-native";
import { colors } from "@/constants/theme";

export type GameFactCounterProps = { current: number; total: number; accessibilityLabel: string };
export function GameFactCounter({ current, total, accessibilityLabel }: GameFactCounterProps) {
  return <Text accessibilityLabel={accessibilityLabel} style={{ color: colors.textMuted, fontSize: 12, fontVariant: ["tabular-nums"], letterSpacing: 1 }}>
    {String(current).padStart(2, "0")} / {String(total).padStart(2, "0")}
  </Text>;
}
