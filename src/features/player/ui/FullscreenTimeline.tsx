import { useState } from "react";
import { usePlayerState } from "../hooks/usePlayerState";
import { playerEngine } from "../engine/playerEngine";
import { TimelineSlider, formatPlaybackTime } from "./TimelineSlider";

// The seek bar is chrome, so it keeps the fixed brand accent rather than the
// current cover's colour. Fullscreen is always dark, so it uses the mint tone.
const TIMELINE_FILL = "var(--brand-stroke)";

export function FullscreenTimeline() {
  const player = usePlayerState();
  const [scrubMs, setScrubMs] = useState<number | null>(null);

  return (
    <div className="flex w-full flex-col gap-[4px]">
      <TimelineSlider
        positionMs={player.positionMs}
        durationMs={player.durationMs}
        onScrub={setScrubMs}
        onSeek={(pos) => {
          setScrubMs(null);
          playerEngine.seek(pos, false, { fast: true });
        }}
        size="md"
        className="w-full"
        fillColor={TIMELINE_FILL}
      />
      <div className="flex items-center justify-between font-montserrat text-caption font-[500] tabular-nums text-white/70">
        <span>{formatPlaybackTime(scrubMs ?? player.positionMs)}</span>
        <span>{formatPlaybackTime(player.durationMs)}</span>
      </div>
    </div>
  );
}
