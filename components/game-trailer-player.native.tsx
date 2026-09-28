import YoutubePlayer from "react-native-youtube-iframe";
import { useEffect, useRef } from "react";

import { createTrailerPlaybackTracker } from "@/lib/discovery-analytics";
import { trackLifecycleEvent } from "@/services/lifecycle-events";

import type { GameTrailerPlayerProps } from "./game-trailer-player.types";

export function GameTrailerPlayer(props: GameTrailerPlayerProps) {
  return <TrailerPlayerContent key={`${props.gameId}:${props.videoId}`} {...props} />;
}

function TrailerPlayerContent({
  gameId,
  height,
  videoId,
  width,
  style,
}: GameTrailerPlayerProps) {
  const playbackTracker = useRef(createTrailerPlaybackTracker());
  const loadRequested = useRef(false);
  const ready = useRef(false);
  const errors = useRef(new Set<string>());
  useEffect(() => {
    if (loadRequested.current) return;
    loadRequested.current = true;
    trackLifecycleEvent("game_trailer_load_requested", { game_id: gameId });
  }, [gameId]);

  return (
    <YoutubePlayer
      height={height}
      onReady={() => {
        if (ready.current) return;
        ready.current = true;
        trackLifecycleEvent("game_trailer_ready", { game_id: gameId });
      }}
      onChangeState={(state: string) => {
        const event = playbackTracker.current(state);
        if (event) trackLifecycleEvent(event, { game_id: gameId });
      }}
      onError={(error: string) => {
        const errorCode = ["HTML5_error", "video_not_found", "embed_not_allowed", "invalid_parameter"].includes(error) ? error : "unknown";
        if (errors.current.has(errorCode)) return;
        errors.current.add(errorCode);
        trackLifecycleEvent("game_trailer_failed", { game_id: gameId, error_code: errorCode, player_ready: ready.current });
      }}
      play={false}
      videoId={videoId}
      width={width}
      viewContainerStyle={style}
      webViewProps={{ allowsInlineMediaPlayback: true }}
    />
  );
}
