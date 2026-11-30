import { InnertubeError, type InnertubeProfile } from "./innertubeClient";
import { PLAYBACK_PROFILES, WEB_PLAYBACK_PROFILES } from "./playbackProfiles";
import { log } from "@/shared/utils/logger";
import {
  resetWebRemixSession,
  resolveWebRemixAudioStream,
} from "./webRemixAudio";
import { resolveWithProfile } from "./profileAudio";
import { assertStreamReachable, isPlaybackRefused } from "./streamProbe";
import type { ResolvedAudioStream } from "./innertubeAudioFormats";
import { IS_WEB_TARGET } from "@/shared/config/runtimeTarget";
import { markStartupStage } from "@/shared/media/playbackStartupTrace";

export type { ResolvedAudioStream } from "./innertubeAudioFormats";

export {
  ANDROID_VR_PROFILE,
  IOS_PROFILE,
  PLAYBACK_PROFILES,
  TV_PROFILE,
  VISIONOS_PROFILE,
  WEB_PLAYBACK_PROFILES,
} from "./playbackProfiles";

let lastWorkingProfile: InnertubeProfile | null = null;

export function resetPlaybackProfilePreference(): void {
  lastWorkingProfile = null;
  webRemixRetryAt = 0;
  webRemixFailures = 0;
}

function orderedProfiles(
  profiles: readonly InnertubeProfile[],
): readonly InnertubeProfile[] {
  if (!lastWorkingProfile || !profiles.includes(lastWorkingProfile))
    return profiles;
  return [
    lastWorkingProfile,
    ...profiles.filter((profile) => profile !== lastWorkingProfile),
  ];
}

const WEB_REMIX_COOLDOWN_MS = 5 * 60 * 1000;

const WEB_REMIX_ATTEMPTS = 2;
const WEB_REMIX_FAILURES_BEFORE_COOLDOWN = 3;

let webRemixRetryAt = 0;
let webRemixFailures = 0;
let lastWebRemixError = "";

async function resolveViaWebRemix(
  videoId: string,
  options: ResolveAudioOptions,
  failures: string[],
  onRefused: (error: unknown) => void,
): Promise<ResolvedAudioStream | null> {
  for (let attempt = 0; attempt < WEB_REMIX_ATTEMPTS; attempt += 1) {
    try {
      const stream = await resolveWebRemixAudioStream(videoId, options);
      await assertStreamReachable(
        stream.url,
        stream.contentLength,
        options.signal,
      );
      webRemixFailures = 0;
      return stream;
    } catch (error) {
      if (options.signal?.aborted) throw error;
      // The first definitive refusal is the signal the fallback hedge waits
      // for: a different catalog can be asked while the profile sweep runs.
      onRefused(error);
      resetWebRemixSession();
      const message = error instanceof Error ? error.message : String(error);
      lastWebRemixError = message;
      failures.push(`WEB_REMIX: ${message}`);
      log(
        "yellow",
        "playback",
        `WEB_REMIX attempt ${attempt + 1} failed: ${message}`,
      );
    }
  }
  webRemixFailures += 1;
  if (webRemixFailures >= WEB_REMIX_FAILURES_BEFORE_COOLDOWN) {
    webRemixRetryAt = Date.now() + WEB_REMIX_COOLDOWN_MS;
    webRemixFailures = 0;
    log(
      "yellow",
      "playback",
      "WEB_REMIX keeps failing, using app profiles for 5 min",
    );
  }
  return null;
}

export interface ResolveAudioOptions {
  signal?: AbortSignal;
  preferredCodec?: "opus" | "aac";
  profiles?: readonly InnertubeProfile[];
  /**
   * Fired once, on the first definitive refusal from a profile or WEB_REMIX: a
   * stream URL rejected with 403, or a player response refused with a bot
   * check / sign-in wall. Network errors, empty responses, video-specific
   * playability failures and a paused WEB_REMIX do not count: those say
   * nothing about whether another catalog would play.
   */
  onFirstRefusal?: () => void;
}

export function toVideoId(trackId: string): string | null {
  const videoId = trackId.replace(/^yt:/, "");
  return /^[a-zA-Z0-9_-]{11}$/.test(videoId) ? videoId : null;
}

/** start of the error message when googlevideo refused the stream of every profile */
export const STREAMS_REFUSED_MESSAGE =
  "YouTube refused every audio stream from this network";

export async function resolveDirectAudioStream(
  trackId: string,
  options: ResolveAudioOptions = {},
): Promise<ResolvedAudioStream> {
  const videoId = toVideoId(trackId);
  if (!videoId)
    throw new InnertubeError(`Track ${trackId} is not a YouTube video.`, 400);
  const failures: string[] = [];
  let profilesTried = 0;
  let profilesRefused = 0;
  let refusalNotified = false;
  const noteRefusal = (error: unknown) => {
    if (refusalNotified || !isPlaybackRefused(error)) return;
    refusalNotified = true;
    options.onFirstRefusal?.();
  };
  // WEB_REMIX is the only path with a PO token, and a PO token is the only way
  // past a bot check on a shared address; the browser mints one in the page and
  // relays the player script. The profiles that need that script still cannot
  // run there, so they stay filtered below.
  const webRemixAllowed = !options.profiles;
  const profiles = (
    options.profiles ??
    (IS_WEB_TARGET ? WEB_PLAYBACK_PROFILES : PLAYBACK_PROFILES)
  ).filter((profile) => !IS_WEB_TARGET || !profile.requiresJsPlayer);
  if (webRemixAllowed && Date.now() >= webRemixRetryAt) {
    const stream = await resolveViaWebRemix(
      videoId,
      options,
      failures,
      noteRefusal,
    );
    if (stream) return stream;
  } else if (webRemixAllowed) {
    failures.push(`WEB_REMIX paused: ${lastWebRemixError}`);
  }
  for (const profile of orderedProfiles(profiles)) {
    profilesTried += 1;
    markStartupStage("youtube:profile", profile.clientName);
    try {
      const stream = await resolveWithProfile(videoId, profile, options);
      lastWorkingProfile = profile;
      return stream;
    } catch (error) {
      if (options.signal?.aborted) throw error;
      noteRefusal(error);
      // A bot-check playability refusal is as much a network refusal as a 403
      // on the stream URL: both mean another upload would be refused too.
      if (isPlaybackRefused(error)) profilesRefused += 1;
      failures.push(
        `${profile.clientName}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
  if (profilesTried > 0 && profilesRefused === profilesTried) {
    markStartupStage("youtube:all_refused", String(profilesTried));
    throw new InnertubeError(
      `${STREAMS_REFUSED_MESSAGE} (${failures.join("; ")}).`,
      403,
    );
  }
  if (IS_WEB_TARGET) {
    // A browser cannot sign in to YouTube, so the bot-check reason would send
    // the listener to a wall the page cannot cross. Report a plain failure;
    // the player then skips instead of pausing on a sign-in prompt.
    throw new InnertubeError(
      "This track cannot be played in this browser right now.",
      403,
    );
  }
  throw new InnertubeError(
    `Direct audio resolution failed (${failures.join("; ")}).`,
    502,
  );
}
