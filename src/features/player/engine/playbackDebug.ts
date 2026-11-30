import {
  clearPlaybackTraces,
  formatStartupRun,
  playbackTraces,
} from "@/shared/media/playbackStartupTrace";
import { probeLinerPlayback } from "@/shared/media/liner/linerPlayback";
import {
  clearSoundCloudResolutionCache,
  soundCloudResolutionCacheStats,
} from "@/shared/media/soundcloud/soundcloudStream";

/**
 * Dev-only console helpers for the playback investigation.
 *
 * The signed-in R2 path cannot be measured from a build without a session, so
 * the probe is a function the listener can run in their own signed-in app:
 *
 *   await __webportPlayback.r2Probe("dQw4w9WgXcQ")
 *   __webportPlayback.print()
 *
 * It is installed only in development, never in a production bundle.
 */
export interface PlaybackDebugTools {
  /** Recent startup runs, newest first. */
  traces: () => ReturnType<typeof playbackTraces>;
  /** Print the recent runs, one line each. */
  print: () => void;
  /** Clear the run buffer and the SoundCloud resolution cache. */
  clear: () => void;
  /** Measure the signed-in R2 presign (and, on web, the first media byte). */
  r2Probe: (videoId: string) => ReturnType<typeof probeLinerPlayback>;
  /** In-memory SoundCloud resolution cache occupancy. */
  soundcloudCache: () => ReturnType<typeof soundCloudResolutionCacheStats>;
}

export function installPlaybackDebugTools(): void {
  if (!import.meta.env.DEV || typeof window === "undefined") return;
  const scope = window as unknown as {
    __webportPlayback?: PlaybackDebugTools;
  };
  if (scope.__webportPlayback) return;
  scope.__webportPlayback = {
    traces: playbackTraces,
    print: () => {
      const runs = playbackTraces();
      if (runs.length === 0) {
        console.info("[playback] no startup runs recorded");
        return;
      }
      for (const run of runs) {
        console.info(
          `[playback] #${run.id} ${run.trackId} ${run.outcome ?? "open"} ${
            run.totalMs ?? "…"
          }ms\n  ${formatStartupRun(run)}`,
        );
      }
    },
    clear: () => {
      clearPlaybackTraces();
      clearSoundCloudResolutionCache();
    },
    r2Probe: probeLinerPlayback,
    soundcloudCache: soundCloudResolutionCacheStats,
  };
}
