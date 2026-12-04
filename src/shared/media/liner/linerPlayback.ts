import { getAuthSession, getValidAccessToken } from "@/shared/api/auth-session";
import { getApiBaseUrl } from "@/shared/api/baseUrl";
import { isAbortError } from "@/shared/utils/abort";
import { log } from "@/shared/utils/logger";
import { markStartupStage } from "@/shared/media/playbackStartupTrace";
import { mediaProxyUrl } from "@/web/proxyUrls";
import { anySignal, timeoutSignal } from "@/shared/utils/abortSignal";

export interface LinerAudioStream {
  url: string;
  expiresAt: string;
  mimeType: string;
  codec?: string;
  size: number;
}

const REQUEST_TIMEOUT_MS = 5_000;
const UNAVAILABLE_BACKOFF_MS = 10 * 60_000;
const NETWORK_BACKOFF_MS = 60_000;

let pausedUntil = 0;

/**
 * A video the API has said it does not host. The presign round trip is the
 * first thing an uncached play waits for, and it is pure overhead once the
 * answer is known: skipping it saves that wait on every repeat of the video.
 * Ten minutes is long enough to cover a listening session and short enough to
 * notice a track that was uploaded in between.
 */
const KNOWN_MISS_MS = 10 * 60_000;
const KNOWN_MISS_LIMIT = 256;
const knownMisses = new Map<string, number>();

function isKnownMiss(videoId: string): boolean {
  const until = knownMisses.get(videoId);
  if (until === undefined) return false;
  if (Date.now() >= until) {
    knownMisses.delete(videoId);
    return false;
  }
  return true;
}

function rememberMiss(videoId: string): void {
  if (!knownMisses.has(videoId) && knownMisses.size >= KNOWN_MISS_LIMIT) {
    const oldest = knownMisses.keys().next();
    if (!oldest.done) knownMisses.delete(oldest.value);
  }
  knownMisses.set(videoId, Date.now() + KNOWN_MISS_MS);
}

/** Exported for tests; a successful resolve clears the entry on its own. */
export function resetLinerMissCache(): void {
  knownMisses.clear();
}

function pause(ms: number, reason: string): void {
  pausedUntil = Date.now() + ms;
  log(
    "yellow",
    "playback",
    `liner audio paused for ${Math.round(ms / 1000)}s: ${reason}`,
  );
}

interface PlaybackResponse {
  ok: boolean;
  status: number;
  body: unknown;
}

/** One owner for the presign request; the probe measures the same call. */
async function requestPlayback(
  videoId: string,
  token: string,
  signal: AbortSignal,
): Promise<PlaybackResponse> {
  const response = await fetch(
    `${getApiBaseUrl()}/v1/tracks/${encodeURIComponent(videoId)}/playback`,
    {
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
      signal,
    },
  );
  const body = await response.json().catch(() => ({}));
  return { ok: response.ok, status: response.status, body };
}

// presigned r2 url, or null so the caller falls back to youtube
export async function resolveLinerStream(
  videoId: string,
  signal?: AbortSignal,
): Promise<LinerAudioStream | null> {
  if (Date.now() < pausedUntil || !getAuthSession()?.accessToken) {
    markStartupStage(
      "r2:skipped",
      getAuthSession()?.accessToken ? "paused" : "signed_out",
    );
    return null;
  }
  if (isKnownMiss(videoId)) {
    markStartupStage("r2:known_miss");
    return null;
  }
  markStartupStage("r2:start");
  const timeout = timeoutSignal(REQUEST_TIMEOUT_MS);
  try {
    const token = await Promise.race([
      getValidAccessToken(),
      new Promise<null>((resolve) =>
        timeout.addEventListener("abort", () => resolve(null), { once: true }),
      ),
    ]);
    if (!token) {
      markStartupStage("r2:no_token");
      return null;
    }
    markStartupStage("r2:token");
    const res = await requestPlayback(
      videoId,
      token,
      signal ? anySignal([signal, timeout]) : timeout,
    );
    markStartupStage("r2:response", String(res.status));
    if (res.ok) {
      knownMisses.delete(videoId);
      return res.body as LinerAudioStream;
    }

    const body = res.body as {
      code?: string;
      retryAfterSeconds?: number;
    };
    if (res.status === 404 && body.code === "PLAYBACK_NOT_FOUND") {
      markStartupStage("r2:not_found");
      rememberMiss(videoId);
      return null;
    }
    if (res.status === 429)
      pause(Math.max(1, body.retryAfterSeconds ?? 60) * 1000, "rate limited");
    else if (res.status === 404 || res.status === 503)
      pause(UNAVAILABLE_BACKOFF_MS, `api answered ${res.status}`);
    return null;
  } catch (error) {
    if (isAbortError(error, signal) && signal?.aborted) throw error;
    markStartupStage(
      "r2:error",
      error instanceof Error ? error.name : "unknown",
    );
    pause(NETWORK_BACKOFF_MS, `lookup failed: ${String(error)}`);
    return null;
  }
}

export interface LinerProbeResult {
  ok: boolean;
  status?: number;
  code?: string;
  /** token resolution, measured from the call, in ms */
  tokenMs: number;
  /** presign request, measured from the call, in ms */
  requestMs: number;
  totalMs: number;
  stream?: LinerAudioStream;
  /**
   * First-byte probe of the presigned object, direct on web while the R2 host
   * answers CORS (`mediaProxyUrl` decides). Null when both the direct and the
   * relayed fetch were refused.
   */
  mediaTtfbMs?: number | null;
  mediaStatus?: number;
  error?: string;
}

/**
 * Dev-only: measure the signed-in R2 path end to end (token, presign response,
 * and on web the first byte of the presigned object). It bypasses the backoff
 * pause so a previous failure does not hide the current state, and it never
 * changes the pause itself. Exposed as `__webportPlayback.r2Probe(videoId)`.
 */
export async function probeLinerPlayback(
  videoId: string,
): Promise<LinerProbeResult> {
  const started = performance.now();
  const result: LinerProbeResult = {
    ok: false,
    tokenMs: 0,
    requestMs: 0,
    totalMs: 0,
  };
  if (!getAuthSession()?.accessToken) {
    result.error = "signed out";
    result.totalMs = Math.round(performance.now() - started);
    return result;
  }
  const timeout = timeoutSignal(REQUEST_TIMEOUT_MS);
  try {
    const token = await Promise.race([
      getValidAccessToken(),
      new Promise<null>((resolve) =>
        timeout.addEventListener("abort", () => resolve(null), { once: true }),
      ),
    ]);
    result.tokenMs = Math.round(performance.now() - started);
    if (!token) {
      result.error = "token unavailable";
      result.totalMs = Math.round(performance.now() - started);
      return result;
    }
    const requestStarted = performance.now();
    const res = await requestPlayback(videoId, token, timeout);
    result.requestMs = Math.round(performance.now() - requestStarted);
    result.status = res.status;
    const body = res.body as
      LinerAudioStream | { code?: string; retryAfterSeconds?: number };
    if (!res.ok) {
      result.code = (body as { code?: string }).code;
      result.totalMs = Math.round(performance.now() - started);
      return result;
    }
    result.ok = true;
    result.stream = body as LinerAudioStream;
    const stream = result.stream;
    // Try the object leg on every target. On web it goes through /__media; on
    // desktop it is the raw presigned url, which reports a CORS failure as
    // null rather than hiding the presign timings.
    if (stream?.url) {
      const mediaStarted = performance.now();
      try {
        const probe = await fetch(
          mediaProxyUrl(stream.url, false, stream.size),
          {
            headers: { range: "bytes=0-0" },
            signal: timeout,
          },
        );
        await probe.body?.cancel().catch(() => undefined);
        result.mediaTtfbMs = Math.round(performance.now() - mediaStarted);
        result.mediaStatus = probe.status;
      } catch {
        result.mediaTtfbMs = null;
      }
    }
    result.totalMs = Math.round(performance.now() - started);
    return result;
  } catch (error) {
    result.error = error instanceof Error ? error.message : String(error);
    result.totalMs = Math.round(performance.now() - started);
    return result;
  }
}

// the api answered but r2 itself is unreachable for this client (tls mitm, blocked
// cloudflare): stop handing out r2 urls for a while so retries go to youtube
export function markLinerStreamFailed(reason: string): void {
  pause(UNAVAILABLE_BACKOFF_MS, `r2 stream failed: ${reason}`);
}

export function resetLinerPlaybackPause(): void {
  pausedUntil = 0;
}
