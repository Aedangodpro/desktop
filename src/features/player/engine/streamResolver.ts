import {
  isYoutubeSignedIn,
  prefersAccountPlayback,
  resolveDirectAudioStream,
  openTvAudioStream,
  resolveTvAudioStream,
  STREAMS_REFUSED_MESSAGE,
  toVideoId,
} from "@/shared/youtube";
import { IOS_PROFILE } from "@/shared/youtube/innertube/playbackProfiles";
import type { InnertubeProfile } from "@/shared/youtube/innertube/innertubeClient";
import {
  isOfflineMode,
  OFFLINE_UNAVAILABLE_MESSAGE,
} from "@/features/connectivity/store/offlineModeStore";
import {
  resolveSoundCloudStream,
  toSoundCloudTrackId,
} from "@/shared/media/soundcloud";
import { resolveLinerStream } from "@/shared/media/liner/linerPlayback";
import { isLocalTrackId, localTrackAudioUrl } from "@/shared/media/local";
import { savedAudioUrl, savedTrackRecord } from "@/shared/media/saved";
import { isAbortError } from "@/shared/utils/abort";
import { log } from "@/shared/utils/logger";
import { rememberStreamOrigin } from "./nowPlayingLog";
import {
  fromInnertubeStream,
  fromLinerStream,
  fromSoundCloudStream,
  fromTvProgressiveStream,
  fromTvStream,
  type PlayableTrack,
  type PlaybackStream,
} from "./playbackStream";
import { findYoutubeStandIn } from "./youtubeStandIn";
import { findAlternateUploads } from "./playbackAlternates";
import { findSoundCloudUploads } from "./soundcloudFallback";
import { findExactSongVersion } from "./exactSongVersion";
import { appAllowsAccountPlayback } from "./accountPlayback";
import { IS_WEB_TARGET } from "@/shared/config/runtimeTarget";
import { mediaProxyUrl } from "@/web/proxyUrls";
import {
  beginStartupRun,
  finishStartupRun,
  markStartupStage,
  resumeStartupTrace,
  suspendStartupTrace,
} from "@/shared/media/playbackStartupTrace";

export interface ResolveStreamOptions {
  progressive?: boolean;
  /**
   * Whether a failed chain is remembered briefly (default true). A preload is
   * speculative and its failure says nothing about a later, deliberate play.
   */
  recordFailure?: boolean;
}

/**
 * How long a track's failed resolution is remembered.
 *
 * A refused track used to walk the whole chain again on every attempt: the
 * catalog search, both catalog search queries, a SoundCloud search of each, and
 * up to six stream resolutions. That is what made one unplayable track look
 * like a fallback storm in the console — and it happened again on every retry,
 * every skip back, and on the runtime's own recovery reload.
 */
const FAILURE_MEMO_MS = 45_000;
const FAILURE_MEMO_LIMIT = 64;

const recentFailures = new Map<string, { at: number; error: Error }>();

/** exported for tests and for a deliberate retry after the cause changes */
export function resetPlaybackFailureMemo(trackId?: string): void {
  if (trackId) recentFailures.delete(trackId);
  else recentFailures.clear();
}

function rememberedFailure(trackId: string): Error | null {
  const entry = recentFailures.get(trackId);
  if (!entry) return null;
  if (Date.now() - entry.at > FAILURE_MEMO_MS) {
    recentFailures.delete(trackId);
    return null;
  }
  return entry.error;
}

function rememberFailure(trackId: string, error: unknown): void {
  const memo = error instanceof Error ? error : new Error(String(error));
  if (
    !recentFailures.has(trackId) &&
    recentFailures.size >= FAILURE_MEMO_LIMIT
  ) {
    const oldest = recentFailures.keys().next();
    if (!oldest.done) recentFailures.delete(oldest.value);
  }
  recentFailures.set(trackId, { at: Date.now(), error: memo });
}

export type {
  BufferedPlaybackStream,
  PlayableTrack,
  PlaybackStream,
  UrlPlaybackStream,
} from "./playbackStream";

async function resolveTvAudio(
  videoId: string,
  progressive: boolean,
  signal?: AbortSignal,
): Promise<PlaybackStream> {
  if (progressive)
    return fromTvProgressiveStream(
      await openTvAudioStream(videoId, { signal }),
    );
  return fromTvStream(await resolveTvAudioStream(videoId, { signal }));
}

async function resolveYoutubeAudio(
  videoId: string,
  progressive: boolean,
  signal?: AbortSignal,
  profiles?: readonly InnertubeProfile[],
  onFirstRefusal?: () => void,
): Promise<PlaybackStream> {
  if (
    isYoutubeSignedIn() &&
    prefersAccountPlayback() &&
    (await appAllowsAccountPlayback())
  ) {
    try {
      const stream = await resolveTvAudio(videoId, progressive, signal);
      log("cyan", "playback", `resolved youtube tv audio for ${videoId}`);
      return stream;
    } catch (error) {
      if (isAbortError(error, signal)) throw error;
      log("yellow", "playback", `youtube tv playback failed: ${String(error)}`);
    }
  }
  return fromInnertubeStream(
    await resolveDirectAudioStream(videoId, {
      signal,
      ...(profiles ? { profiles } : {}),
      ...(onFirstRefusal ? { onFirstRefusal } : {}),
    }),
  );
}

async function resolveYoutubeStandIn(
  track: PlayableTrack,
  progressive: boolean,
  signal?: AbortSignal,
): Promise<PlaybackStream> {
  const videoId = await findYoutubeStandIn(track, signal);
  if (!videoId) throw new Error("No matching YouTube track found");
  log(
    "cyan",
    "playback",
    `resolved youtube stand-in ${videoId} for "${track.title}"`,
  );
  const stream = await resolveYoutubeAudio(videoId, progressive, signal);
  stream.standIn = true;
  return stream;
}

async function resolveSoundCloud(
  track: PlayableTrack,
  progressive: boolean,
  signal?: AbortSignal,
): Promise<PlaybackStream> {
  try {
    return fromSoundCloudStream(
      await resolveSoundCloudStream(track.id, { signal }),
    );
  } catch (soundCloudError) {
    if (isAbortError(soundCloudError, signal)) throw soundCloudError;
    log(
      "yellow",
      "playback",
      `soundcloud resolution failed, searching youtube: ${String(soundCloudError)}`,
    );
    try {
      return await resolveYoutubeStandIn(track, progressive, signal);
    } catch (standInError) {
      if (isAbortError(standInError, signal)) throw standInError;
      throw soundCloudError;
    }
  }
}

/** Each re-upload is a fresh chance at the bot check; three is the sweet spot. */
const MAX_ALTERNATE_ATTEMPTS = 3;

/**
 * Re-uploads are probed with the client that actually hands audio to music
 * videos, instead of sweeping every profile again, so more uploads fit in the
 * same request budget.
 */
const REPLACEMENT_PROFILES: readonly InnertubeProfile[] | undefined =
  IS_WEB_TARGET ? [IOS_PROFILE] : undefined;

async function findPlaybackReplacements(
  track: PlayableTrack,
  refusedVideoId: string,
  signal?: AbortSignal,
): Promise<string[]> {
  const ids: string[] = [];
  // The catalog match is quality-vetted, so it gets the first try. Both
  // searches are relayed requests that answer independently, so they run side
  // by side instead of one after the other: the sequential pair was most of
  // the wait before the first replacement was even probed.
  const [curated, uploads] = await Promise.all([
    findYoutubeStandIn(track, signal, refusedVideoId).catch(() => null),
    findAlternateUploads(track, refusedVideoId, signal).catch(() => []),
  ]);
  if (curated && curated !== refusedVideoId) ids.push(curated);
  for (const id of uploads) if (!ids.includes(id)) ids.push(id);
  return ids.slice(0, MAX_ALTERNATE_ATTEMPTS);
}

/**
 * The same recording on SoundCloud, which does not bot-check the network the
 * way YouTube does. Used when YouTube refuses the track and its re-uploads, so
 * a flagged address still plays instead of skipping.
 */
async function playSoundCloudUploads(
  track: PlayableTrack,
  uploads: readonly string[],
  signal?: AbortSignal,
): Promise<PlaybackStream | null> {
  let lastError: unknown = null;
  for (const upload of uploads) {
    try {
      const stream = fromSoundCloudStream(
        await resolveSoundCloudStream(upload, { signal }),
      );
      stream.standIn = true;
      markStartupStage("soundcloud:selected", upload);
      log(
        "cyan",
        "playback",
        `youtube refused "${track.title}", playing the soundcloud upload ${upload}`,
      );
      return stream;
    } catch (error) {
      if (isAbortError(error, signal)) throw error;
      lastError = error;
    }
  }
  // a match that will not open is different from no match at all, and the
  // difference is invisible without this line
  if (uploads.length > 0)
    log(
      "yellow",
      "playback",
      `soundcloud upload for "${track.title}" did not play: ${String(lastError)}`,
    );
  return null;
}

/**
 * How long YouTube re-uploads get after the first definitive refusal before a
 * warm SoundCloud answer is preferred. A single refused video may still play
 * through another upload, so the sweep is not abandoned at the first refusal;
 * it is bounded so a flagged network cannot spend ten seconds on probes when
 * another catalog already answered.
 */
export const REFUSAL_REPLACEMENT_BUDGET_MS = 3_500;

/**
 * YouTube bot-checks individual uploads (Topic-channel audio especially) even
 * when the rest of the catalog plays. Another upload of the same recording is
 * usually accepted, so a refused video is retried as a stand-in before the
 * track is reported unavailable.
 *
 * The other catalog is the hedge: it starts on the first definitive refusal
 * (not after the whole sweep) and is awaited only if YouTube loses. Starting
 * early is what turns a refused track's 8–12 s into the time one SoundCloud
 * search takes; starting on the first refusal rather than every network error
 * keeps a healthy YouTube path from paying for it.
 */
async function resolveYoutubeVideoWithStandIn(
  track: PlayableTrack,
  videoId: string,
  progressive: boolean,
  signal?: AbortSignal,
): Promise<PlaybackStream> {
  const soundCloudController = new AbortController();
  const forwardAbort = () => soundCloudController.abort(signal?.reason);
  if (signal?.aborted) forwardAbort();
  else signal?.addEventListener("abort", forwardAbort, { once: true });
  let soundCloudLookup: Promise<string[]> | null = null;
  // The budget may only yield to an answer that actually arrived. A lookup
  // still in flight, or one that found nothing, must not cut the re-upload
  // sweep short. The box keeps TypeScript from narrowing the mutable field to
  // `null` at the read below (it is assigned inside a callback).
  const warm = { uploads: null as string[] | null };
  const findSoundCloud = () => {
    soundCloudLookup ??= findSoundCloudUploads(
      track,
      soundCloudController.signal,
    )
      .catch(() => [] as string[])
      .then((uploads) => {
        warm.uploads = uploads;
        return uploads;
      });
    return soundCloudLookup;
  };
  let firstRefusalAt = 0;
  const hedge = () => {
    if (firstRefusalAt) return;
    firstRefusalAt = Date.now();
    markStartupStage("youtube:first_refusal");
    markStartupStage("soundcloud:hedge_start");
    void findSoundCloud();
  };
  try {
    try {
      return await resolveYoutubeAudio(
        videoId,
        progressive,
        signal,
        undefined,
        hedge,
      );
    } catch (error) {
      if (isAbortError(error, signal)) throw error;
      // Every profile's stream was refused, so this network is blocked for
      // YouTube and a different video would be refused too: only another
      // catalog can play the track.
      const everyClientRefused =
        error instanceof Error &&
        error.message.startsWith(STREAMS_REFUSED_MESSAGE);
      markStartupStage(
        "youtube:primary_failed",
        everyClientRefused ? "all_refused" : "partial",
      );
      // When every client was refused the other catalog is the only source
      // that can answer, so it is asked alongside the (skipped) probes.
      if (everyClientRefused) void findSoundCloud();
      if (!everyClientRefused) {
        markStartupStage("replacements:start");
        const replacements = await findPlaybackReplacements(
          track,
          videoId,
          signal,
        );
        markStartupStage("replacements:done", String(replacements.length));
        for (const [index, replacement] of replacements.entries()) {
          const warmAnswer = (warm.uploads?.length ?? 0) > 0;
          // Always try at least one re-upload. After that, only an existing
          // SoundCloud answer can end the sweep early: when the other catalog
          // found nothing, giving up here would turn a slow but playable
          // track into a failure.
          if (
            index > 0 &&
            warmAnswer &&
            firstRefusalAt > 0 &&
            Date.now() - firstRefusalAt > REFUSAL_REPLACEMENT_BUDGET_MS
          ) {
            markStartupStage("replacements:budget_spent");
            break;
          }
          log(
            "yellow",
            "playback",
            `youtube refused ${videoId}, trying the stand-in ${replacement} for "${track.title}"`,
          );
          try {
            const stream = await resolveYoutubeAudio(
              replacement,
              progressive,
              signal,
              REPLACEMENT_PROFILES,
            );
            stream.standIn = true;
            return stream;
          } catch (replacementError) {
            if (isAbortError(replacementError, signal)) throw replacementError;
          }
        }
      }
      markStartupStage("soundcloud:await");
      const soundCloud = await playSoundCloudUploads(
        track,
        await findSoundCloud(),
        signal,
      );
      if (soundCloud) return soundCloud;
      throw error;
    }
  } finally {
    signal?.removeEventListener("abort", forwardAbort);
    soundCloudController.abort();
  }
}

async function resolveYoutubeTrack(
  track: PlayableTrack,
  rowVideoId: string,
  progressive: boolean,
  signal?: AbortSignal,
): Promise<PlaybackStream> {
  const songId = track.audioVariant
    ? await findExactSongVersion(track, rowVideoId, signal)
    : null;
  if (songId)
    log(
      "cyan",
      "playback",
      `album row ${rowVideoId} is a ${track.audioVariant}, playing the song ${songId}`,
    );
  const videoId = songId ?? rowVideoId;
  markStartupStage("r2:lookup", videoId);
  const liner = await resolveLinerStream(videoId, signal);
  if (liner) {
    markStartupStage("r2:resolved");
    log("cyan", "playback", `resolved liner audio (r2) for "${track.title}"`);
    return fromLinerStream(liner, track);
  }
  markStartupStage("r2:fallthrough");
  return resolveYoutubeVideoWithStandIn(track, videoId, progressive, signal);
}

// A browser cannot load googlevideo directly (no CORS, and Innertube refuses
// the preflight), so everything googlevideo serves goes through the relay. A
// presigned R2 object does answer a page fetch, so `mediaProxyUrl` keeps it
// direct unless a refused source has switched this session back to the relay.
function withWebMediaProxy(stream: PlaybackStream): PlaybackStream {
  if (!IS_WEB_TARGET) return stream;
  if (!("url" in stream) || !stream.url) return stream;
  return {
    ...stream,
    url: mediaProxyUrl(stream.url, false, stream.contentLength),
  };
}

export async function resolvePlaybackStream(
  track: PlayableTrack,
  signal?: AbortSignal,
  options: ResolveStreamOptions = {},
): Promise<PlaybackStream> {
  const remembers = options.recordFailure !== false;
  // One run per foreground load. A speculative preload resolves through the
  // same providers, so it suspends recording instead of opening a run.
  if (remembers) beginStartupRun(track.id);
  else suspendStartupTrace();
  if (remembers) {
    const failed = rememberedFailure(track.id);
    if (failed) {
      log(
        "yellow",
        "playback",
        `"${track.title}" failed moments ago, not walking the chain again: ${failed.message}`,
      );
      finishStartupRun("memoized_failure");
      throw failed;
    }
  }
  try {
    const stream = withWebMediaProxy(
      await resolveStream(track, signal, options),
    );
    recentFailures.delete(track.id);
    rememberStreamOrigin(track.id, stream);
    markStartupStage("resolve:stream", stream.source);
    return stream;
  } catch (error) {
    // A skip is not a failure: recording it as one pollutes both the failure
    // memo and the startup trace with a run that ended mid-resolve. Only the
    // caller's own signal counts; a provider-internal AbortError is a failure.
    const aborted = Boolean(signal?.aborted);
    if (remembers && !aborted) rememberFailure(track.id, error);
    if (remembers) finishStartupRun(aborted ? "aborted" : "resolution_failed");
    throw error;
  } finally {
    if (!remembers) resumeStartupTrace();
  }
}

async function resolveStream(
  track: PlayableTrack,
  signal?: AbortSignal,
  options: ResolveStreamOptions = {},
): Promise<PlaybackStream> {
  const progressive = options.progressive ?? false;
  if (isLocalTrackId(track.id))
    return {
      url: localTrackAudioUrl(track.id),
      source: "local",
      expiresAtMs: null,
      mimeType: "",
      codec: "local",
      bitrate: 0,
    };
  const saved = savedTrackRecord(track.id);
  if (saved)
    return {
      url: savedAudioUrl(saved),
      expiresAtMs: null,
      mimeType: saved.mimeType,
      codec: "local",
      bitrate: 0,
    };
  if (isOfflineMode()) throw new Error(OFFLINE_UNAVAILABLE_MESSAGE);
  const resolve = (bounded: AbortSignal | undefined) => {
    if (toSoundCloudTrackId(track.id))
      return resolveSoundCloud(track, progressive, bounded);
    const videoId = toVideoId(track.id);
    if (videoId)
      return resolveYoutubeTrack(track, videoId, progressive, bounded);
    return resolveYoutubeStandIn(track, progressive, bounded);
  };
  return progressive ? withResolveTimeout(signal, resolve) : resolve(signal);
}

export const RESOLVE_TIMEOUT_MS = 25_000;
export const RESOLVE_TIMEOUT_MESSAGE =
  "Timed out looking for a playable stream";

export async function withResolveTimeout<T>(
  signal: AbortSignal | undefined,
  run: (signal: AbortSignal) => Promise<T>,
  timeoutMs = RESOLVE_TIMEOUT_MS,
): Promise<T> {
  const controller = new AbortController();
  const timedOut = new Error(RESOLVE_TIMEOUT_MESSAGE);
  const forward = () => controller.abort(signal?.reason);
  if (signal?.aborted) forward();
  else signal?.addEventListener("abort", forward, { once: true });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort(timedOut);
      reject(timedOut);
    }, timeoutMs);
  });
  try {
    return await Promise.race([run(controller.signal), deadline]);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", forward);
  }
}
