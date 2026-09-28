import * as SplashScreen from "expo-splash-screen";
import type { Href } from "expo-router";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";

import {
  getOnboardingState,
  type OnboardingStatePatch,
  type PersistedOnboardingState,
  updateOnboardingState,
} from "@/db/onboarding";
import type {
  NotificationPreference,
  OnboardingStep,
} from "@/db/schema";
import { trackLifecycleEvent } from "@/services/lifecycle-events";

type SelectedGame = {
  coverUrl: string | null;
  id: number;
  name: string;
};

type OnboardingContextValue = {
  completeOnboarding: () => Promise<void>;
  saveNotificationPreference: (
    preference: NotificationPreference,
  ) => Promise<void>;
  savePlatforms: (platformIds: string[], source?: "onboarding" | "settings") => Promise<void>;
  saveSelectedGame: (game: SelectedGame) => Promise<void>;
  setStep: (step: OnboardingStep) => Promise<void>;
  state: PersistedOnboardingState;
};

const OnboardingContext = createContext<OnboardingContextValue | null>(null);

export function getOnboardingResumeHref(
  state: PersistedOnboardingState,
): Href {
  switch (state.currentStep) {
    case "platforms":
      return "/(onboarding)/platforms";
    case "games":
      return "/(onboarding)/games";
    case "rating":
      return state.selectedGameId
        ? {
            pathname: "/(onboarding)/rating/[id]",
            params: {
              coverUrl: state.selectedGameCoverUrl ?? "",
              id: String(state.selectedGameId),
              name: state.selectedGameName ?? "",
            },
          }
        : "/(onboarding)/games";
    case "notifications":
      return "/(onboarding)/notifications";
    case "paywall":
      return "/paywall";
    case "completed":
      return "/";
    case "welcome":
    default:
      return "/(onboarding)";
  }
}

export function OnboardingProvider({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const [hydrationError, setHydrationError] = useState<string | null>(null);
  const [state, setState] = useState<PersistedOnboardingState | null>(null);
  const persistedStateRef = useRef<PersistedOnboardingState | null>(null);
  const completionInFlight = useRef<Promise<void> | null>(null);

  useEffect(() => {
    let active = true;

    void getOnboardingState()
      .then((persistedState) => {
        if (active) {
          persistedStateRef.current = persistedState;
          setState(persistedState);
        }
      })
      .catch((error) => {
        if (!active) return;
        console.error("Unable to load onboarding state", error);
        trackLifecycleEvent("onboarding_state_load_failed");
        setHydrationError("onboarding-state-unavailable");
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!state && !hydrationError) return;

    const frame = requestAnimationFrame(() => {
      void SplashScreen.hideAsync();
    });
    return () => cancelAnimationFrame(frame);
  }, [hydrationError, state]);

  const persist = useCallback(async (patch: OnboardingStatePatch) => {
    const next = await updateOnboardingState(patch);
    persistedStateRef.current = next;
    setState(next);
  }, []);

  const persistStep = useCallback(async (patch: OnboardingStatePatch, action: string) => {
    const previousStep = persistedStateRef.current?.currentStep;
    try {
      await persist(patch);
    } catch (error) {
      trackLifecycleEvent("onboarding_step_failed", { step: previousStep, action });
      throw error;
    }
    if (patch.currentStep && patch.currentStep !== previousStep) {
      trackLifecycleEvent("onboarding_step_changed", {
        from_step: previousStep,
        to_step: patch.currentStep,
        action,
      });
    }
  }, [persist]);

  const completeOnboarding = useCallback(async () => {
    if (completionInFlight.current) {
      await completionInFlight.current;
      return;
    }
    if (persistedStateRef.current?.onboardingCompletedAt) return;
    const completion = persistStep({
      currentStep: "completed",
      onboardingCompletedAt: new Date(),
    }, "complete").then(() => {
      trackLifecycleEvent("onboarding_completed", {}, { journey: true });
    }).finally(() => { completionInFlight.current = null; });
    completionInFlight.current = completion;
    await completion;
  }, [persistStep]);
  const saveNotificationPreference = useCallback(
    async (notificationPreference: NotificationPreference) => {
      const changed = persistedStateRef.current?.notificationPreference !== notificationPreference;
      await persistStep({ currentStep: "paywall", notificationPreference }, "notification_preference");
      if (!changed) return;
      trackLifecycleEvent(
        notificationPreference === "enabled"
          ? "onboarding_notifications_enabled"
          : "onboarding_notifications_declined",
        { preference: notificationPreference },
        { journey: notificationPreference === "enabled" },
      );
    },
    [persistStep],
  );
  const savePlatforms = useCallback(
    async (selectedPlatformIds: string[], source: "onboarding" | "settings" = "onboarding") => {
      const previous = persistedStateRef.current?.selectedPlatformIds ?? [];
      const changed = previous.length !== selectedPlatformIds.length || previous.some((id) => !selectedPlatformIds.includes(id));
      try {
        await persist({ selectedPlatformIds });
      } catch (error) {
        trackLifecycleEvent(source === "settings" ? "platform_preferences_update_failed" : "onboarding_step_failed", {
          step: source === "onboarding" ? "platforms" : undefined,
          action: "platform_selection",
        });
        throw error;
      }
      if (!changed) return;
      trackLifecycleEvent(source === "settings" ? "platform_preferences_updated" : "onboarding_platforms_selected", {
        platform_count: selectedPlatformIds.length,
        platform_ids: selectedPlatformIds.join(","),
      });
    },
    [persist],
  );
  const saveSelectedGame = useCallback(
    async (game: SelectedGame) => {
      await persistStep({
        currentStep: "rating",
        selectedGameCoverUrl: game.coverUrl,
        selectedGameId: game.id,
        selectedGameName: game.name,
      }, "game_selection");
    },
    [persistStep],
  );
  const setStep = useCallback(
    async (currentStep: OnboardingStep) => {
      const isStarting =
        persistedStateRef.current?.currentStep === "welcome" && currentStep === "platforms";
      await persistStep({ currentStep }, "navigate");
      if (isStarting) trackLifecycleEvent("onboarding_started");
    },
    [persistStep],
  );

  const value = useMemo<OnboardingContextValue | null>(() => {
    if (!state) return null;

    return {
      completeOnboarding,
      saveNotificationPreference,
      savePlatforms,
      saveSelectedGame,
      setStep,
      state,
    };
  }, [
    completeOnboarding,
    saveNotificationPreference,
    savePlatforms,
    saveSelectedGame,
    setStep,
    state,
  ]);

  if (hydrationError) {
    return (
      <View style={{ flex: 1, justifyContent: "center", padding: 24 }}>
        <Text selectable>{t("Unable to load onboarding state.")}</Text>
      </View>
    );
  }

  if (!state) return null;

  return (
    <OnboardingContext.Provider value={value}>
      {children}
    </OnboardingContext.Provider>
  );
}

export function useOnboarding() {
  const context = useContext(OnboardingContext);
  if (!context) {
    throw new Error("useOnboarding must be used inside OnboardingProvider");
  }
  return context;
}
