import type { HapticPatternName } from "./haptic-patterns";

type Player = { preset: () => void; pattern?: HapticPatternName };
export function createHapticPolicy() {
  let active = true;
  let reduced = false;
  let playPattern: ((name: HapticPatternName) => boolean) | undefined;
  return {
    configure(next: { active: boolean; reduced: boolean }) {
      active = next.active;
      reduced = next.reduced;
    },
    register(player: (name: HapticPatternName) => boolean) {
      playPattern = player;
      return () => { if (playPattern === player) playPattern = undefined; };
    },
    play({ preset, pattern }: Player) {
      if (!active) return;
      // Feedback must never turn a successful save into an application error.
      try {
        if (pattern && !reduced && playPattern?.(pattern)) return;
        preset();
      } catch { /* Unsupported or interrupted native engine: visual feedback remains. */ }
    },
  };
}
