import {
  fetchSoundCloudApi,
  type SoundCloudRequestOptions,
} from "./soundcloudApi";
import { downloadHlsAudio } from "./soundcloudHls";
import {
  parseSoundCloudTrack,
  toSoundCloudTrackId,
  type SoundCloudTrackInfo,
  type SoundCloudTranscoding,
} from "./soundcloudTrack";
import {
  playableTranscodings,
  SoundCloudUnavailableError,
  transcodingFormat,
  type SoundCloudCodec,
} from "./soundcloudTranscodings";
import { signedUrlExpiry } from "./signedUrlExpiry";
import { markStartupStage } from "@/shared/media/playbackStartupTrace";

interface SoundCloudStreamFormat {
  mimeType: string;
  codec: SoundCloudCodec;
  bitrate: number;
}

export interface SoundCloudUrlStream extends SoundCloudStreamFormat {
  url: string;
  expiresAt: string | null;
  contentLength?: number;
  blob?: undefined;
}

export interface SoundCloudBufferedStream extends SoundCloudStreamFormat {
  blob: Blob;
  expiresAt: null;
  contentLength: number;
  url?: undefined;
}

export type ResolvedSoundCloudStream =
  SoundCloudUrlStream | SoundCloudBufferedStream;

const UNSIGNED_URL_TTL_MS = 4 * 60_000;
/**
 * The track lookup is metadata plus its transcoding list. Its track
 * authorization is time-limited, so this cache is minutes, not hours, and a
 * track that fails to open is re-fetched before the error is reported.
 */
const TRACK_CACHE_TTL_MS = 5 * 60_000;
/** Never hand out a media url that is about to expire under the player. */
const MEDIA_URL_SAFETY_MS = 30_000;
const MAX_CACHE_ENTRIES = 200;

interface CachedTrack {
  track: SoundCloudTrackInfo;
  expiresAt: number;
}

interface CachedMediaUrl {
  url: string;
  expiresAt: number;
}

const trackCache = new Map<string, CachedTrack>();
const mediaUrlCache = new Map<string, CachedMediaUrl>();

function putBounded<T>(cache: Map<string, T>, key: string, value: T): void {
  cache.delete(key);
  cache.set(key, value);
  while (cache.size > MAX_CACHE_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    cache.delete(oldest);
  }
}

/** Dev-only counters and the invalidation hook used by the debug tools. */
export function soundCloudResolutionCacheStats(): {
  tracks: number;
  mediaUrls: number;
} {
  return { tracks: trackCache.size, mediaUrls: mediaUrlCache.size };
}

export function clearSoundCloudResolutionCache(): void {
  trackCache.clear();
  mediaUrlCache.clear();
}

function mediaUrlCacheKey(
  track: SoundCloudTrackInfo,
  transcoding: SoundCloudTranscoding,
): string {
  return `${track.id}:${transcoding.url}`;
}

/** Drop every cached answer for one track, metadata and signed urls alike. */
function invalidateTrackResolution(trackId: string): void {
  trackCache.delete(trackId);
  const prefix = `${trackId}:`;
  for (const key of mediaUrlCache.keys())
    if (key.startsWith(prefix)) mediaUrlCache.delete(key);
}

async function lookupTrack(
  soundCloudId: string,
  options: SoundCloudRequestOptions,
): Promise<{ track: SoundCloudTrackInfo; cached: boolean }> {
  const cached = trackCache.get(soundCloudId);
  if (cached && cached.expiresAt > Date.now()) {
    // refresh LRU position
    putBounded(trackCache, soundCloudId, cached);
    markStartupStage("soundcloud:lookup", "cached");
    return { track: cached.track, cached: true };
  }
  markStartupStage("soundcloud:lookup", "network");
  const response = await fetchSoundCloudApi(
    `/tracks/${soundCloudId}`,
    {},
    options,
  );
  if (response.status === 404 || response.status === 410)
    throw new SoundCloudUnavailableError("not_found");
  if (response.status === 403) throw new SoundCloudUnavailableError("blocked");
  if (!response.ok)
    throw new Error(`SoundCloud track lookup returned HTTP ${response.status}`);
  const track = parseSoundCloudTrack(await response.json());
  if (!track) throw new SoundCloudUnavailableError("not_found");
  putBounded(trackCache, soundCloudId, {
    track,
    expiresAt: Date.now() + TRACK_CACHE_TTL_MS,
  });
  markStartupStage("soundcloud:lookup_done");
  return { track, cached: false };
}

async function transcodingMediaUrl(
  track: SoundCloudTrackInfo,
  transcoding: SoundCloudTranscoding,
  options: SoundCloudRequestOptions,
): Promise<string> {
  const cacheKey = mediaUrlCacheKey(track, transcoding);
  const cached = mediaUrlCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    putBounded(mediaUrlCache, cacheKey, cached);
    markStartupStage("soundcloud:media_url", "cached");
    return cached.url;
  }
  markStartupStage("soundcloud:media_url", "network");
  const params: Record<string, string> = track.trackAuthorization
    ? { track_authorization: track.trackAuthorization }
    : {};
  const response = await fetchSoundCloudApi(transcoding.url, params, options);
  if (!response.ok)
    throw new Error(`SoundCloud stream url returned HTTP ${response.status}`);
  const body: unknown = await response.json();
  const url =
    typeof body === "object" && body !== null && "url" in body
      ? body.url
      : undefined;
  if (typeof url !== "string" || !url)
    throw new Error("SoundCloud stream url response has no url");
  // The cached url must outlive the next play, not merely the next request:
  // stop using it while there is still time for the player to open it.
  const signed = signedUrlExpiry(url);
  const ttl = signed
    ? signed.getTime() - Date.now() - MEDIA_URL_SAFETY_MS
    : UNSIGNED_URL_TTL_MS;
  if (ttl > 10_000)
    putBounded(mediaUrlCache, cacheKey, {
      url,
      expiresAt: Date.now() + Math.min(ttl, UNSIGNED_URL_TTL_MS),
    });
  markStartupStage("soundcloud:media_url_done");
  return url;
}

function urlExpiry(url: string): string {
  const signed = signedUrlExpiry(url);
  const now = Date.now();
  return new Date(
    signed && signed.getTime() > now
      ? signed.getTime()
      : now + UNSIGNED_URL_TTL_MS,
  ).toISOString();
}

async function openTranscoding(
  track: SoundCloudTrackInfo,
  transcoding: SoundCloudTranscoding,
  options: SoundCloudRequestOptions,
): Promise<ResolvedSoundCloudStream> {
  const format = transcodingFormat(transcoding);
  const mediaUrl = await transcodingMediaUrl(track, transcoding, options);
  if (transcoding.protocol === "progressive") {
    return { ...format, url: mediaUrl, expiresAt: urlExpiry(mediaUrl) };
  }
  markStartupStage("hls:start");
  const bytes = await downloadHlsAudio(mediaUrl, { signal: options.signal });
  markStartupStage("hls:complete", `${Math.round(bytes.byteLength / 1024)}kb`);
  return {
    ...format,
    blob: new Blob([bytes], { type: format.mimeType }),
    expiresAt: null,
    contentLength: bytes.byteLength,
  };
}

async function openFirstTranscoding(
  track: SoundCloudTrackInfo,
  options: SoundCloudRequestOptions,
): Promise<ResolvedSoundCloudStream> {
  let lastError: unknown = new SoundCloudUnavailableError(
    "no_playable_transcoding",
  );
  for (const transcoding of playableTranscodings(track)) {
    try {
      return await openTranscoding(track, transcoding, options);
    } catch (error) {
      if (options.signal?.aborted) throw error;
      lastError = error;
    }
  }
  throw lastError;
}

export async function resolveSoundCloudStream(
  trackId: string,
  options: SoundCloudRequestOptions = {},
): Promise<ResolvedSoundCloudStream> {
  const soundCloudId = toSoundCloudTrackId(trackId);
  if (!soundCloudId) throw new SoundCloudUnavailableError("not_found");
  const { track, cached } = await lookupTrack(soundCloudId, options);
  try {
    return await openFirstTranscoding(track, options);
  } catch (error) {
    if (options.signal?.aborted) throw error;
    // A cached transcoding list or media url can be stale (the authorization or
    // the signed url aged out). Re-resolve once from fresh metadata before the
    // track is called unplayable; the retry is one request, a false failure is
    // a skipped song.
    if (!cached) throw error;
    // Both caches can be the stale one: the signed media url has its own
    // entry, so deleting only the track would re-use the same dead url.
    invalidateTrackResolution(soundCloudId);
    const fresh = await lookupTrack(soundCloudId, options);
    return openFirstTranscoding(fresh.track, options);
  }
}
