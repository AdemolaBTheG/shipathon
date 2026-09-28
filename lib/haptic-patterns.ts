import type { Pattern } from "react-native-pulsar";

function beats(values: [number, number, number][]): Pattern {
  return {
    discretePattern: values.map(([time, amplitude, frequency]) => ({ time, amplitude, frequency })),
    continuousPattern: { amplitude: [], frequency: [] },
  };
}

// Milliseconds; all phrases are finite, quiet and under 400ms. Reserve the
// rising three-beat phrases for finished games, unlocked Pro and earned badges.
export const hapticPatterns = {
  completed: beats([[0, 0.2, 0.38], [90, 0.32, 0.52], [210, 0.48, 0.68]]),
  purchased: beats([[0, 0.18, 0.4], [85, 0.3, 0.58], [190, 0.42, 0.72]]),
  rated: beats([[0, 0.16, 0.58], [85, 0.28, 0.7]]),
  shared: beats([[0, 0.18, 0.42], [100, 0.26, 0.64]]),
  resolveMatch: beats([[0, 0.12, 0.42], [75, 0.24, 0.64]]),
  badge: beats([[0, 0.16, 0.4], [100, 0.28, 0.56], [230, 0.38, 0.7]]),
} satisfies Record<string, Pattern>;
export type HapticPatternName = keyof typeof hapticPatterns;
