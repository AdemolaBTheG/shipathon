# Savepoint — Shipaton 2026 submission draft

## Project overview

**Project name:** Savepoint

**Recommended tagline:** Turn every game discovery into a backlog you’ll actually play.

**Elevator pitch:**

Gamers discover great titles everywhere, then lose them in bookmarks, screenshots, and endless wishlists. Savepoint captures a game from a shared link and turns it into a living gaming bucket list you can organize, complete, rate, and share with friends.

### Alternate taglines

- Save the games you discover. Finish the ones you love.
- Your gaming bucket list, from discovery to completion.
- Save it. Play it. Rate it. Share it.

## Project story

### Inspiration

The game you want to play next often appears while you are watching a video or scrolling a social feed. You think, “I should play that,” then the post disappears into bookmarks, screenshots, or memory. Traditional backlogs solve the storage problem, but they can quickly become another list to maintain.

We built Savepoint to connect discovery with actually playing. Saving should take seconds, deciding what comes next should feel inviting, and completing a game should preserve the story of that playthrough.

### What it does

Savepoint is a cinematic, local-first gaming bucket list for iPhone. Players can:

- Save a game from a shared link at the moment they discover it.
- Return to the original source from the game page, preserving why the game caught their attention.
- Organize games as Want to Play, Playing, Completed, Shelved, or Abandoned.
- Track progress and start and completion dates, then flow directly into a half-star rating when a game is completed.
- Use Tonight’s Pick, playtime estimates, recommendations, and upcoming-release alerts to decide what to play next.
- Compare libraries, ratings, status, and progress with friends and send game recommendations directly to them.
- Keep the personal backlog fast and available on-device while using optional cloud features for friends and sharing.

Savepoint Pro is powered by RevenueCat. The free library supports ten games; saving an eleventh presents the native RevenueCat paywall. Pro also unlocks features such as release alerts and expanded decision tools. Purchases, restores, entitlement refreshes, and subscription management use RevenueCat’s native SDK, Paywalls, and Customer Center.

### How we built it

Savepoint uses Expo Router, React Native, and TypeScript. SQLite with Drizzle ORM is the local source of truth for the personal library. Supabase powers optional profiles, friends, shared libraries, and recommendations. Game metadata comes through a server-side IGDB proxy so credentials never ship in the app. RevenueCat powers purchases and Pro entitlement checks, OneSignal supports notification permission and messaging infrastructure, and PostHog measures the product and purchase funnels without recording game titles or private recommendation notes.

The share extension and link-resolution service turn a shared page into a structured game record. The app retains the source URL so users can reopen the original post later. Native widgets provide Quick Save, Playing Now, and Tonight’s Pick surfaces outside the app.

### Challenges

The hardest part was making “save it when you see it” reliable. Links from videos and social posts rarely contain clean game metadata, so Savepoint has to resolve the source, identify the game, fetch canonical data, and preserve the original link without making the user wait through a fragile flow.

We also had to keep a local-first library consistent with optional social data, native widgets, notification schedules, and RevenueCat entitlements. The product must remain useful offline while cloud-backed features recover cleanly from missing connectivity or account state.

### Accomplishments

- A working share-to-save flow that remembers the original discovery source.
- A complete loop from Want to Play through progress, completion, and rating.
- Friend comparison and direct game recommendations rather than static list exports.
- A cinematic interface that makes a backlog feel like a personal game journal.
- A production RevenueCat implementation covering paywalls, purchases, restores, entitlements, and Customer Center.
- A live US App Store release during the Shipaton eligibility window.

### What we learned

Reducing friction at discovery matters more than adding another browsing surface. We also learned that a backlog becomes useful when it helps answer a concrete question—“What should I play tonight?”—and when completion creates a satisfying next action instead of a dead end.

### What’s next

Next we want to add collaborative and public lists, deeper creator-led collections, smarter resurfacing of forgotten games, and more ways for friends to turn recommendations into shared play experiences.

## Influencer Award — Gaming fit

Savepoint was built for the **Influencer Award — Gaming: Mr Lewis Blogs Gaming** brief.

The brief asks for a gaming bucket list that makes games effortless to save at discovery, keeps backlog management enjoyable, supports completion and rating, and makes sharing natural. Savepoint maps directly to each point:

| Judging point | Savepoint proof |
| --- | --- |
| Save at discovery | iOS share extension, Quick Save, link resolution, and retained original source URL |
| Organize | Five clear states, filters, progress, dates, platforms, and collection views |
| Complete and rate | Completion flow leads into a half-star rating experience |
| Make the backlog enjoyable | Cinematic game pages, Tonight’s Pick, quick wins, playtime estimates, widgets, facts, and release alerts |
| Share naturally | Friend invites, library comparison, games in common, activity, and direct recommendations |

## Suggested demo video structure (under two minutes)

1. **0:00–0:12 — The problem and pitch**  
   “Great games show up everywhere, but the ones we mean to play disappear into screenshots and bookmarks. Savepoint turns every discovery into a backlog you’ll actually play.”
2. **0:12–0:32 — Save at discovery**  
   Share a game link into Savepoint, confirm the resolved game, then show “Saved from YouTube” and “Open original post” on its detail page.
3. **0:32–0:55 — Organize and finish**  
   Move the game through Want to Play and Playing, update progress, mark it Completed, and show the rating flow.
4. **0:55–1:18 — Make the backlog enjoyable**  
   Show Tonight’s Pick, Quick Wins or personalized recommendations, a rich game detail page, and an upcoming release alert.
5. **1:18–1:38 — Friends and sharing**  
   Compare libraries, show games in common, and recommend a game directly to a friend.
6. **1:38–1:52 — Monetization**  
   Attempt to save an eleventh game, show the RevenueCat paywall, and briefly show restore or Customer Center.
7. **1:52–2:00 — Category close**  
   “Savepoint is our entry for the Influencer Award — Gaming: a bucket list that carries every game from discovery to completion, rating, and sharing.”

Keep the core story within two minutes. Use the app running on a real or simulated iPhone, clear narration, and no influencer likeness, logo, voice, or branding.

## Screenshot sequence

Use portrait screenshots at **1179 × 2556**, without a device frame:

1. **Save it when you see it** — Quick Save or the resolved shared link.
2. **Know what to play next** — Home with Tonight’s Pick and discovery rails.
3. **Track every playthrough** — Game detail with progress, source, rating, and rich metadata.
4. **Your backlog, organized** — Library collection and status filters.
5. **Better with friends** — Friend comparison or direct recommendation.
6. **Savepoint Pro** — RevenueCat paywall with the value proposition visible.

The first gallery image should communicate the discovery-to-backlog promise without requiring the caption.

## Technology tags

Suggested tags: RevenueCat, Expo, React Native, TypeScript, Expo Router, SQLite, Drizzle ORM, Supabase, IGDB, OneSignal, PostHog, iOS, Local First, Widgets, In-App Purchases.

## Submission inventory

### Ready

- Project name: **Savepoint**
- Tagline and project story: drafted above
- US App Store URL: https://apps.apple.com/us/app/video-game-tracker-joylogue/id6802416457
- First App Store release: September 1, 2026
- Current App Store version at audit: 1.1, released September 7, 2026
- 1024 × 1024 icon: `assets/images/icon.png`
- RevenueCat purchase integration and live App Store in-app purchases
- English project copy
- Influencer Gaming category explanation

### Still needed before submission

- A public or unlisted YouTube/Vimeo demo URL; private videos are not accepted.
- Eight 1179 × 2556 screenshots without a device frame are exported in `assets/store/devpost/`.
- The RevenueCat **project ID** from the RevenueCat dashboard. Do not use the EAS project ID from `app.config.ts`.
- A free trial or promo/offer code that gives judges access to all Pro features.
- The final team-member list and each member’s Devpost account.
- Any category-specific metrics or proof you want judges to see.
- A final private-browser test of the store and video links.

## Recommended categories

- **Primary:** Influencer Award — Gaming: Mr Lewis Blogs Gaming
- **Also defensible:** RevenueCat Design Award
- **Only if campaign proof is ready:** Keep Them Coming Back Award — OneSignal. The rules require a deployed campaign and an explanation of the messaging experience, not only an SDK integration.

## Final checklist

- Confirm the app remains downloadable in the United States.
- Confirm the demo matches the currently published build.
- Put the pitch, core loop, RevenueCat purchase experience, and category fit inside the first two minutes.
- Upload the 1024 × 1024 icon and at least one 1179 × 2556 frameless screenshot.
- Add the live App Store URL, public/unlisted video URL, RevenueCat project ID, and judge access code.
- Keep all submission material in English.
- Submit before **September 30, 2026 at 11:45 PM PDT** (**October 1 at 8:45 AM in Vienna**).
- Open the public entry after submission and verify formatting, embeds, links, and all five completed Devpost steps.
- Submit early; the entry remains editable until the deadline.

## Sources

- [RevenueCat submission walkthrough](https://www.revenuecat.com/blog/engineering/how-to-submit-your-app-for-shipaton)
- [Shipaton 2026 Devpost page and category criteria](https://revenuecat-shipaton-2026.devpost.com/)
- [Savepoint on the US App Store](https://apps.apple.com/us/app/video-game-tracker-joylogue/id6802416457)
