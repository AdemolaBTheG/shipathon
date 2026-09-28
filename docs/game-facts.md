# Behind the game

## Flow

Game details reads `GET /api/games/facts/:id/:locale`. Ready cards are shared by IGDB ID, language (`en`, `de`, `fr`, `es`) and `GAME_FACTS_VERSION`. A cached read never calls Gemini or signs in. The native React Query cache retains ready cards for a day.

On a missing entry the client uses its existing anonymous Supabase identity and sends an authenticated POST to the same route. An atomic Postgres claim permits only one worker for that cache key. The response is 202; Expo Server `deferTask` owns the worker lifecycle. The client polls for at most 30 seconds. Loading is optional and never blocks the rest of game details. Empty results, unavailable configuration and failed jobs hide the section.

The worker has a 24-second source/model deadline, plus a bounded 5-second database write. A 90-second lease lets a later visit recover a terminated worker. Failed jobs have a one-day cooldown and at most three attempts per content version. This is a lease-based, request-triggered worker, not an always-running durable queue: recovery requires another visit.

## Sources and review

1. IGDB supplies the game's identity and its exact English Wikipedia article URL. Client-provided source URLs and game names are never trusted.
2. MediaWiki supplies revision-pinned development/design/music passages. Plot and story sections are excluded, and source input is capped at 14,000 characters.
3. Gemini 3.1 Flash-Lite writes up to three short localized cards from those passages only. It does not use Google Search grounding or invent facts from memory.
4. Validation requires exact evidence from a known passage, bounded copy, unique text and no spoiler flag. A separate model pass checks entailment, translation, duplicates and spoilers. Only approved cards are stored.
5. Each card opens its source revision. The UI credits Wikipedia contributors, identifies the AI adaptation, and links CC BY-SA 4.0. Stored evidence is internal, not returned by the public endpoint.

AI review is not human verification. Start by inspecting generated cards for your popular games in `game_fact_sets`. Set `review_status='human-reviewed'` after checking them, or `review_status='rejected'` to withdraw a set. The public route hides rejected sets. Existing device caches can retain previously served content for up to a day. Correct content manually or explicitly invalidate the row; do not increment the global content version casually, as that creates new generation work for every game.

## Setup

- Apply `supabase/add-game-facts.sql` in the SQL Editor of the Supabase project used by `EXPO_PUBLIC_SUPABASE_URL`.
- Add `SUPABASE_SECRET_KEY` (new server secret) or `SUPABASE_SERVICE_ROLE_KEY` (legacy service role) to `.env.local` and the EAS Hosting environment. Never prefix it with `EXPO_PUBLIC_`. The existing Supabase URL/public key are also needed for authentication.
- Keep `GEMINI_API_KEY`, `TWITCH_CLIENT_ID` and `TWITCH_CLIENT_SECRET` in the server environment.
- Restart Metro after changing environment variables. For production, export and deploy the existing server-only root: `EXPO_SERVER_ONLY=1 EXPO_NO_DEPLOY=0 npx expo export --platform web --api-only --output-dir dist/facts-api-release`, then `EXPO_SERVER_ONLY=1 EXPO_NO_DEPLOY=0 npx eas-cli@latest deploy --prod --environment production --export-dir dist/facts-api-release --non-interactive`. The forwarding route exists under `server-app/api/games/facts/` too. Native production builds set `EXPO_NO_DEPLOY=1`, so they do not publish API changes automatically.
- No new native module or native rebuild is required by this feature. `expo-server` was already transitive and is now a direct server dependency.

The Supabase migration and server credentials are configured in the current project. Missing configuration still returns `unavailable` without invoking Gemini. Hosting deployments need the server variables available at deploy time; local unit/SQL tests do not substitute for a deployed smoke test.

Wikipedia requests use `redirect: "manual"` and reject non-OK responses, including redirects. Cloudflare's worker runtime rejects `redirect: "error"` with a TypeError, even though Node accepts it.

## Cost controls

`game_fact_budget` defaults to 100 claimed jobs globally per UTC day and 5 per anonymous user per UTC day. Each job permits at most two model calls, with a fixed model, bounded input and 2,200 output tokens per call. Claims count even when a job fails. Set `daily_limit=0` to stop new generation while continuing to serve existing cards. Raise limits only deliberately. The global cap still applies if someone creates new anonymous identities.

These are request/token bounds, not an exact currency budget. Configure provider billing alerts and API restrictions as well. Inspect daily counts in `game_fact_usage` and safe failure codes in `game_fact_sets.error_code`; logs intentionally omit API keys, bearer tokens and full provider responses. Old usage rows may be pruned after their UTC day has passed.

## Verification

Run `npm test`, `npx tsc --noEmit` and `npx expo-doctor`. The SQL tests execute the actual migration with PGlite, including quotas, lease recovery and denied client access. Provider tests verify evidence/review failure paths without paid calls.

For a deployed smoke test, open an uncached popular game's details, confirm one pending row becomes ready/empty, then open the same game and language from another session. Its `attempts` and the daily quota count must not increase on that second read. Verify another language receives its own entry. Without a token, POST must return 401; malformed IDs/languages must return 400.

Production verification on 2026-09-07: EAS Hosting deployment `9zzdy4pjo4` is promoted to `https://joylogue.expo.app`. Portal (`71`) generated two AI-reviewed cards in English and two in German; the German claim and polling ran through the production alias. Repeat English GETs left attempts and the global generation count unchanged, and returned no internal evidence. Unauthenticated POST returned 401, invalid IDs/locales returned 400, and the existing game-detail endpoint returned 200. Temporary anonymous smoke identities were deleted. The one English failure from the unsupported redirect mode was retried after the fix without resetting attempts or quota usage. All 25 facts tests and TypeScript passed; Expo Doctor passed 20/21 checks with existing SDK patch-version mismatches.

For motion testing, open `joylogue://game/71?factsPreview=3` in a development build. Change the last value to `1` or `2` to test partial stacks. Only this explicit development-only flag loads `tests/fixtures/game-facts-preview.ts`; normal visits to Portal and every production build use the real backend. The preview makes no facts requests and is labeled as sample data. Verify both swipe directions, cancel/vertical scrolling, repeated cycling, Next button, source links, Dynamic Type, rotation and Reduce Motion. Judge performance on a physical device release build, not just Simulator.
