import assert from "node:assert/strict";
import test from "node:test";
import { createCollectionViewTracker, createDiscoverySearchTracker, createTrailerPlaybackTracker, getAnalyticsLinkSource } from "../lib/discovery-analytics.ts";

const settled = { key: "search:zelda", enabled: true, current: true, loading: false, fetching: false, failed: false, resultCount: 12 };

test("search waits for debounced current data and emits one outcome through re-renders, refetches and pagination", () => {
  const update = createDiscoverySearchTracker();
  assert.deepEqual(update({ ...settled, current: false }), []);
  assert.deepEqual(update({ ...settled, loading: true, fetching: true }), ["game_search_started"]);
  assert.deepEqual(update({ ...settled, loading: true, fetching: true }), []);
  assert.deepEqual(update(settled), ["game_search_results_viewed"]);
  assert.deepEqual(update(settled), []);
  assert.deepEqual(update({ ...settled, fetching: true }), []);
  assert.deepEqual(update({ ...settled, resultCount: 24 }), []);
});

test("cached searches settle immediately; empty and failed searches stay distinct; clearing starts a new attempt", () => {
  const update = createDiscoverySearchTracker();
  assert.deepEqual(update(settled), ["game_search_started", "game_search_results_viewed"]);
  assert.deepEqual(update({ ...settled, key: "empty", resultCount: 0 }), ["game_search_started", "game_search_empty"]);
  assert.deepEqual(update({ ...settled, key: "failed", resultCount: 0, failed: true }), ["game_search_started", "game_search_failed"]);
  assert.deepEqual(update({ ...settled, enabled: false }), []);
  assert.deepEqual(update(settled), ["game_search_started", "game_search_results_viewed"]);
});

test("an intermediate stale query never claims the previous query's results", () => {
  const update = createDiscoverySearchTracker();
  update(settled);
  assert.deepEqual(update({ ...settled, key: "search:new", current: false }), []);
  assert.deepEqual(update({ ...settled, key: "search:new", fetching: true, loading: true }), ["game_search_started"]);
  assert.deepEqual(update({ ...settled, key: "search:new", resultCount: 0 }), ["game_search_empty"]);
});

test("link analytics expose only allowlisted categories, never custom hosts or URL data", () => {
  assert.equal(getAnalyticsLinkSource("https://www.youtube.com/watch?v=private&email=person@example.com"), "youtube");
  assert.equal(getAnalyticsLinkSource("https://youtu.be/private"), "youtube");
  assert.equal(getAnalyticsLinkSource("https://youtube.com.example.com/person"), "web");
  assert.equal(getAnalyticsLinkSource("https://private-workplace.example/person?q=private"), "web");
  assert.equal(getAnalyticsLinkSource("https://user:password@youtube.com/"), "invalid");
  assert.equal(getAnalyticsLinkSource("file:///private/secret"), "invalid");
  assert.equal(getAnalyticsLinkSource("private text"), "invalid");
  assert.equal(getAnalyticsLinkSource(null), "none");
});

test("trailer counts confirmed playback once and distinguishes pause, resume, finish and replay", () => {
  const update = createTrailerPlaybackTracker();
  assert.equal(update("unstarted"), null);
  assert.equal(update("video cued"), null);
  assert.equal(update("buffering"), null);
  assert.equal(update("playing"), "game_trailer_played");
  assert.equal(update("playing"), null);
  assert.equal(update("buffering"), null);
  assert.equal(update("playing"), null);
  assert.equal(update("paused"), "game_trailer_paused");
  assert.equal(update("paused"), null);
  assert.equal(update("buffering"), null);
  assert.equal(update("playing"), "game_trailer_resumed");
  assert.equal(update("ended"), "game_trailer_completed");
  assert.equal(update("ended"), null);
  assert.equal(update("playing"), "game_trailer_replayed");
});


test("collection results require focus and settled data; refetches and rerenders cannot inflate views", () => {
  const update = createCollectionViewTracker();
  const state = { key: "completed:all", focused: true, ready: true, failed: false, resultCount: 4 };
  assert.equal(update({ ...state, focused: false }), null);
  assert.equal(update({ ...state, ready: false }), null);
  assert.equal(update(state), "viewed");
  assert.equal(update(state), null);
  assert.equal(update({ ...state, focused: false }), null);
  assert.equal(update({ ...state, resultCount: 5 }), null);
  assert.equal(update({ ...state, key: "completed:unrated", resultCount: 0 }), "empty");
});

test("collection errors are separate from empty data and recovery gets an observable outcome", () => {
  const update = createCollectionViewTracker();
  const state = { key: "upcoming:private input", focused: true, ready: true, failed: true, resultCount: 0 };
  assert.equal(update(state), "failed");
  assert.equal(update(state), null);
  assert.equal(update({ ...state, failed: false }), "empty");
  assert.equal(update({ ...state, key: "upcoming:next input", failed: false, resultCount: 3 }), "viewed");
});
