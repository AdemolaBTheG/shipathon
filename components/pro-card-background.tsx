import { Canvas, Fill, Shader, Skia } from "@shopify/react-native-skia";
import { useIsFocused } from "expo-router";
import { useEffect, useState } from "react";
import { AccessibilityInfo, AppState, StyleSheet, View } from "react-native";
import { useDerivedValue, useFrameCallback, useReducedMotion, useSharedValue } from "react-native-reanimated";

import { colors } from "@/constants/theme";

// Two broad light pools, with a quiet centre to keep the copy readable.
const effect = Skia.RuntimeEffect.Make(`
  uniform float2 resolution;
  uniform float time;
  uniform float3 accent;
  half4 main(float2 position) {
    float2 uv = position / resolution;
    float2 a = float2(0.18 + 0.16 * sin(time * 0.19), 0.1 + 0.25 * cos(time * 0.15));
    float2 b = float2(0.86 + 0.12 * cos(time * 0.17), 0.82 + 0.16 * sin(time * 0.21));
    float light = exp(-dot(uv-a, uv-a) * 7.0) * 0.14
                + exp(-dot(uv-b, uv-b) * 9.0) * 0.20;
    float rim = pow(abs(uv.y * 2.0 - 1.0), 16.0) * 0.045;
    return half4(mix(float3(0.065), accent, light + rim), 1.0);
  }
`);
const primary = Skia.Color(colors.primary);
const accent = [primary[0], primary[1], primary[2]];

export function ProCardBackground({ visible }: { visible: boolean }) {
  const focused = useIsFocused();
  const initialReducedMotion = useReducedMotion();
  const [reducedMotion, setReducedMotion] = useState(initialReducedMotion);
  const [foreground, setForeground] = useState(AppState.currentState === "active");
  const [size, setSize] = useState({ width: 0, height: 0 });
  const time = useSharedValue(0);
  const frame = useFrameCallback(({ timeSincePreviousFrame }) => {
    time.value += Math.min(timeSincePreviousFrame ?? 0, 64) / 1000;
  }, false);

  useEffect(() => {
    const app = AppState.addEventListener("change", state => setForeground(state === "active"));
    const motion = AccessibilityInfo.addEventListener("reduceMotionChanged", setReducedMotion);
    return () => { app.remove(); motion.remove(); };
  }, []);
  useEffect(() => {
    frame.setActive(visible && focused && foreground && !reducedMotion && !!effect);
    return () => frame.setActive(false);
  }, [visible, focused, foreground, reducedMotion, frame]);

  const uniforms = useDerivedValue(() => ({
    resolution: [size.width, size.height], time: time.value, accent,
  }), [size.width, size.height]);

  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      onLayout={({ nativeEvent }) => setSize(nativeEvent.layout)}
      style={[StyleSheet.absoluteFill, { backgroundColor: colors.surface }]}
    >
      {effect && size.width > 0 && size.height > 0 ? (
        <Canvas style={StyleSheet.absoluteFill}>
          <Fill><Shader source={effect} uniforms={uniforms} /></Fill>
        </Canvas>
      ) : null}
    </View>
  );
}
