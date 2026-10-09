import { colors } from "@/constants/theme";

// Completion is the only color change; use the same rounding as the percentage.
export function getProgressColor(percentage: number): string {
  "worklet";
  return Math.round(Math.max(0, Math.min(100, percentage))) === 100
    ? colors.success
    : colors.primary;
}
