import { Host } from "@expo/ui";
import { Text } from "@expo/ui/swift-ui";
import { animation, Animation, contentTransition, font, foregroundStyle, kerning, monospacedDigit } from "@expo/ui/swift-ui/modifiers";
import { View } from "react-native";
import { useReducedMotion } from "react-native-reanimated";
import { colors } from "@/constants/theme";
import type { GameFactCounterProps } from "./game-fact-counter";

export function GameFactCounter({ current, total, accessibilityLabel }: GameFactCounterProps) {
  const reducedMotion = useReducedMotion();
  return <View accessible accessibilityLabel={accessibilityLabel} accessibilityRole="text">
    <Host matchContents pointerEvents="none" accessibilityElementsHidden>
      <Text modifiers={[
        font({ size: 12 }), foregroundStyle(colors.textMuted), kerning(1), monospacedDigit(),
        contentTransition("numericText"),
        animation(Animation.easeOut({ duration: reducedMotion ? 0 : 0.18 }), current),
      ]}>{`${String(current).padStart(2, "0")} / ${String(total).padStart(2, "0")}`}</Text>
    </Host>
  </View>;
}
