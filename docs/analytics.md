# Joylogue analytics

PostHog product events go through `trackLifecycleEvent` in `services/lifecycle-events.ts`. Events carry `analytics_version: 2` and `app_environment` (`development`, `production`), including automatic SDK events through `before_send`. The root analytics manager supplies current membership (`unknown`, `free`, `pro`) and billing environment (`unknown`, `test`, `store`), tracks Expo Router screen templates, and records actual onboarding step views. Membership remains unknown until customer information is available. Screen/touch autocapture is disabled to prevent duplicate route events and capture of route parameters. SDK application lifecycle and error tracking remain enabled.

## Event ownership

| Funnel | Important events and meaning |
| --- | --- |
| Discovery | `game_search_started` → results viewed / empty / failed; result selection, filters and pagination have separate events. A debounced query is one attempt; stale results, ordinary refetches and unfocused screens cannot inflate results views. Only query length is captured. |
| Library | `game_save_requested` → canonical `game_added`, cancellation or failure. The repository emits `game_added` once for a newly persisted game, with `entry_point` and `has_source`. An existing-game save does not add another conversion. |
| Library browsing | Overview/collection views, load failures, search results/empty/failure, filters, grid/shelf changes and game selection. Collection results require focus and settled data; search input is debounced and only its length is captured. |
| Home | Feed/collection results, empty/error states, filters, retries and attributed game selections. `home_recommendation_viewed` requires both the parent list item to be visible and the screen to have focus. Loading recommendations is distinct from viewing them. |
| Free limit | Free users can save 10 games. Adding an 11th invokes the existing native RevenueCat paywall method; a confirmed Pro entitlement resumes the pending save. `library_limit_reached` and `library_limit_resolved` include the actual library count, free limit and game ID. Pro bypass does not count as hitting the free limit. Existing games remain editable. |
| Monetization | `paywall_requested` → `paywall_presented` → `paywall_result`, with source/trigger and duration. Native imperative paywalls confirm presentation retrospectively only from results that prove it. Errors leave presentation unknown; `NOT_PRESENTED` is not a view. Purchase/restore events never invent charged amounts. |
| Billing health | `billing_setup_*`, `billing_identification_*` and `billing_identity_unavailable` separate initialization/identity failures from checkout. Customer-center restore cancellations are distinct from errors. `refund_result: submitted` means the request was submitted, not approved. An offerings refresh failure cannot erase a successful transaction or valid customer information. |
| Play and completion | Repository-owned `game_status_changed`, `game_progress_updated`, `game_completed` and completion reversal events. Progress completion and rating prompts capture viewed and responded (accept/defer) steps separately from committed mutations. |
| Ratings | `rating_save_requested` / removal requests and failures lead to repository-owned `game_rated` / `game_rating_removed`. Unchanged values remain silent. |
| Import | Link request/start/result, quota blocks, cancellation, failure, candidate selection, fallback and shared input. Captures a bounded source category, not the supplied URL. |
| Details and facts | Focused game views, description expansion, screenshot/trailer interactions, original source and external link requests/outcomes. Fact impressions require actual visibility and dedupe each position; loaded data is distinct from seen data. |
| Social | Recommendation send and response outcomes are owned by the service after confirmed persistence; duplicate sends, raced acknowledgements and demo records do not create conversions. Screens own focused readiness/errors, discovery, recipient selection and note/detail opening. `friend_request_resolved` reports pending/already-friends state: the RPC may return an existing request ID, so creation is unknown. Friend responses have service-owned outcomes. |
| Cloud sync | Actual snapshot publication reports start/synced/failure with item count and duration, including invite preparation. Throttled and coalesced calls do not generate extra operations. No snapshot rows or private IDs enter events. |
| Sharing | Invite/badge sharing and copy requests/outcomes. Android native Share cannot prove sharing, so it reports sheet closure with unknown outcome. Backup export likewise reports sheet closure, never recipient delivery. |
| Onboarding | Actual screen views, explicit game/platform choices, persisted step transitions, skipped steps, errors and completion. Later settings changes do not inflate onboarding selections. |
| Settings and badges | Profile/avatar changes, backup import/export and settings navigation/errors; newly inserted badge unlocks plus badge detail/reveal/share engagement. |
| Notifications | `notification_permission_requested` → result or failure, with source and a bounded failure stage. A failed push opt-in cannot erase a granted OS permission result. Release alerts report their Pro gate, scheduling result, and entitlement revocation; their native paywall uses `source=release_alert` and `trigger=pro_feature`. Native clicks emit `notification_opened` with a known notification category and safe destination; repeated native callbacks are deduped by a bounded in-memory ID set. Subscription changes and setup/read errors are explicit. |
| Widgets | Root-owned `widget_opened` identifies Quick Save, Playing Now and Tonight's Pick from known route/source pairs. `widget_shuffle_requested` → result/failure tracks the actual native shuffle callback. Background timeline refreshes do not count as user interaction. |
| Identity | `analytics_identity_resolved` distinguishes anonymous/account identity without duplicating user IDs in event properties; `analytics_identity_failed` records failure without provider messages. |

Success belongs to the operation owner. A screen may report an attempt or a prompt decision; it must not emit another copy of the database/service success. Analytics failure cannot fail a user operation. Badge synchronization is secondary to game persistence: a badge failure is recorded separately and cannot erase a successful game event or provoke a save retry.

## Existing event migration

Use these canonical events for new funnels. The duplicate screen aliases are no longer emitted:

| Previous screen alias | Canonical event |
| --- | --- |
| `game_saved` | `game_added` |
| `backlog_status_changed` | `game_status_changed` |
| `progress_updated` | `game_progress_updated` |
| `rating_set` | `game_rated` |
| `rating_removed` | `game_rating_removed` |
| `widget_quick_save_opened` | `widget_opened` with `widget: quick_save` |
| `friend_request_sent` | `friend_request_resolved` (RPC cannot prove new creation) |

`game_completed` and link-import `game_added` previously had both screen and repository owners; each now has a single repository owner. Historical dashboards should account for that change and filter version 2 when evaluating the new funnels.

## Data boundaries and verification

No new event sends raw search queries, notes, display names, shared URLs, invite tokens, credentials or provider error messages. Game IDs and game titles are public catalogue data. Screens use templates such as `/invite/[token]`, never the actual path. `before_send` also redacts nested URL/token fields because automatic SDK app-open events otherwise include the initial deep link.

Tests cover storage-success ordering and deduplication, failed writes, no-op mutations, transport failures, private properties, safe route changes, SDK deep-link redaction/environment context, native and embedded paywall outcomes, setup/customer-center/refunds, cancelled/failed restores, search attempt deduplication, recommendations, friend responses, snapshot sync, onboarding coalescing, notification permissions/native callbacks and demo exclusions. Test transports/native adapters are mocked: these tests do not send synthetic conversions to the live PostHog project.

On September 6, 2026, a read-only check confirmed that the connected PostHog project matches the app configuration and is ingesting events. The preceding day contained 110 events when first checked, including the historical progress/rating aliases. A subsequent query confirmed 13 version-2 `$screen` events, all with membership and billing context. This verifies screen/context delivery, not every conversion path. Production purchase, sharing and permission outcomes remain covered by native-adapter tests rather than synthetic live conversions.

For new production funnels, filter `analytics_version = 2` and `app_environment = production`; exclude demo/preview data where the event carries that flag. Historical events predate these properties and the canonical-owner corrections. No historical data or dashboards were rewritten by this pass.
