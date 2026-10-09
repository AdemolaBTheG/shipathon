import { LinearGradient } from "expo-linear-gradient";
import { StyleSheet } from "react-native";
import { colors } from "@/constants/theme";

// Web keeps the same tonal direction without requiring CanvasKit bootstrap.
export function ProCardBackground({ visible: _visible }: { visible: boolean }) {
  return <LinearGradient pointerEvents="none" colors={[colors.surface, "#353535", colors.background]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />;
}
