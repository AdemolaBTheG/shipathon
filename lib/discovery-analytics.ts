/** Only bounded platform names enter analytics; never domains, paths or queries. */
export function getAnalyticsLinkSource(value: string | null | undefined) {
  if (!value) return "none";
  try {
    const url = new URL(value);
    if (!["https:", "http:"].includes(url.protocol) || url.username || url.password) return "invalid";
    const host = url.hostname.toLowerCase().replace(/\.$/, "");
    const platforms = {
      youtube: ["youtube.com", "youtu.be"],
      tiktok: ["tiktok.com"],
      instagram: ["instagram.com"],
      steam: ["steampowered.com", "steamcommunity.com"],
      twitch: ["twitch.tv"],
      reddit: ["reddit.com", "redd.it"],
      wikipedia: ["wikipedia.org"],
    };
    for (const [platform, domains] of Object.entries(platforms)) {
      if (domains.some((domain) => host === domain || host.endsWith(`.${domain}`))) return platform;
    }
    return "web";
  } catch {
    return "invalid";
  }
}

type SearchSnapshot = {
  key: string;
  enabled: boolean;
  current: boolean;
  loading: boolean;
  fetching: boolean;
  failed: boolean;
  resultCount: number;
};

/** One started/result pair per settled input; background refetches and pagination stay silent. */
export function createDiscoverySearchTracker() {
  let activeKey: string | null = null;
  let completed = false;
  return (snapshot: SearchSnapshot) => {
    if (!snapshot.enabled) {
      activeKey = null;
      completed = false;
      return [];
    }
    if (!snapshot.current) return [];
    const events: string[] = [];
    if (snapshot.key !== activeKey) {
      activeKey = snapshot.key;
      completed = false;
      events.push("game_search_started");
    }
    if (!completed && !snapshot.loading && !snapshot.fetching) {
      completed = true;
      events.push(snapshot.failed ? "game_search_failed" : snapshot.resultCount === 0 ? "game_search_empty" : "game_search_results_viewed");
    }
    return events;
  };
}

/** YouTube's confirmed state callbacks, not touches on its embedded controls. */
export function createTrailerPlaybackTracker() {
  let previousState: string | null = null;
  let played = false;
  let paused = false;
  let ended = false;
  return (state: string) => {
    if (state === previousState) return null;
    previousState = state;
    if (state === "playing") {
      const event = !played ? "game_trailer_played" : ended ? "game_trailer_replayed" : paused ? "game_trailer_resumed" : null;
      played = true;
      paused = false;
      ended = false;
      return event;
    }
    if (state === "paused" && played && !paused) {
      paused = true;
      return "game_trailer_paused";
    }
    if (state === "ended" && played && !ended) {
      ended = true;
      return "game_trailer_completed";
    }
    return null;
  };
}

/** Settled collection states are counted once per input, never per rerender/refetch. */
export function createCollectionViewTracker() {
  let previousKey: string | null = null;
  return ({ key, focused, ready, failed, resultCount }: {
    key: string;
    focused: boolean;
    ready: boolean;
    failed: boolean;
    resultCount: number;
  }) => {
    if (!focused || !ready) return null;
    const stateKey = JSON.stringify([key, failed]);
    if (previousKey === stateKey) return null;
    previousKey = stateKey;
    return failed ? "failed" : resultCount === 0 ? "empty" : "viewed";
  };
}
