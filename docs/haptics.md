# Joylogue haptics

Pulsar 1.6.1 is the single haptic engine. Use `appHaptics` from `lib/haptics.ts` for JavaScript workflow events. Gesture worklets may use the safe `lib/pulsar.ts` adapter for realtime texture and threshold detents. Do not import the native package directly into screens: its enforcing TurboModule import prevents unsupported runtimes from rendering.

## Interaction vocabulary

| Workflow | Feedback ownership |
| --- | --- |
| Save from search, platform, genre, recommendations, details or a resolved link | The screen emits `saved` after SQLite persistence; cancelled quota paywalls emit no save cue. |
| Status change | Menus emit selection only for a changed value; the screen emits start, completion or confirmation after persistence. |
| Progress | Quiet realtime texture, stronger quarter milestones and smaller 10% detents; persisted progress emits `progressSaved`; completion emits `completed`. Pending saves disable the control. |
| Rating | Realtime texture with half-star detents; accessibility adjustments emit selection only on change; saving emits `rated`. |
| Link recognition | Resolve start → match, choice/empty, or failure; cancelled, superseded and unmounted requests cannot emit late feedback. |
| Discovery, filters and facts | Light navigation or changed-selection feedback; fact deck commits emit once. No continuous scrolling haptics. |
| Onboarding | Step advancement and selection; first saved game and notification preference outcomes follow persistence. |
| Social and sharing | Successful friend/recommendation mutations, clipboard copy and confirmed native shares; dismissed share sheets stay quiet. |
| Purchases and quota paywalls | Provider owns invocation and native confirmed outcomes. An already-reported billing error keeps its visual message while suppressing a second haptic at the save screen. |
| Badges | Existing peel/polish threshold effects remain; finishing a polish uses the custom badge phrase. |
| Settings | Confirmed profile/platform/restore outcomes, explicit navigation and errors; background synchronization is silent. |

`haptic-patterns.ts` defines finite, low-intensity custom phrases for completed games, ratings, link matches, sharing, Pro purchases and badges. These use Pulsar's pattern composer rather than JavaScript timers. Ordinary saves use a short latch.

## Lifecycle and accessibility

`AppHapticsManager` is mounted once at the root. It stops native feedback on suspension, resets the shared realtime composer, and recreates rich pattern players in the foreground. Reduced Motion uses a single preset for outcomes and disables continuous gesture texture; discrete value steps remain. Gesture controls observe accessibility changes during the session.

Native module absence falls back to silent, worklet-safe hooks. Native haptic errors never reject an otherwise successful workflow. Haptics accompany existing visual feedback and are not required to use the app. Native tabs, passive loads, unchanged selections, cancelled purchases and background updates intentionally stay quiet.

## Verification

Automated tests cover policy fallbacks, foreground/background behavior, safe missing-module loading, finite valid patterns, and already-reported error identity. The full suite passed (47 tests). TypeScript and scoped haptics lint were run. Expo Doctor reports existing SDK patch-version mismatches. The existing RevenueCat initialization effect also has lint findings unrelated to this integration.

The running iOS simulator was checked through game details → progress sheet → dismiss. It cannot demonstrate tactile quality. On physical iOS/Android hardware, feel-check: completion vs ordinary save, a slow/reversed rating drag, 10%/quarter progress detents, a cancelled drag, background/resume during an interaction, Reduce Motion, cancelled paywall and confirmed restore. No physical-device feel claim is made by simulator or unit-test results.
