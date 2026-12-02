import { InnertubeError } from "./innertubeClient";
import { mediaProxyUrl } from "@/web/proxyUrls";

const PROBE_OFFSET = 1_048_576 + 4096;
const REJECTED_PREFIX = "stream url rejected with";

/** googlevideo answered 403 to a stream url it handed out: the network is refused, not the track */
export function isStreamRefused(error: unknown): boolean {
  return (
    error instanceof InnertubeError &&
    error.status === 403 &&
    error.message.startsWith(REJECTED_PREFIX)
  );
}

/**
 * Reasons that mean the player request itself was refused (a bot check or a
 * sign-in wall), as opposed to this particular video being unavailable. Those
 * reasons travel as a plain `InnertubeError(message, 403)` from
 * `playabilityError`, so they do not match `isStreamRefused`.
 *
 * They belong in the same class for the fallback: another upload will be
 * refused the same way, and the other catalog is the only source that can
 * answer. A video-specific refusal ("Video unavailable", a region block) is
 * deliberately not included — a re-upload may still play.
 */
// A bare `LOGIN_REQUIRED` status is an age gate, not a network refusal: it can
// hide a playable re-upload, so it is deliberately absent. A real bot check or
// sign-in wall carries one of these reasons.
const PLAYABILITY_REFUSAL_MARKERS = [
  "not a bot",
  "sign in to continue",
] as const;

export function isPlayabilityRefused(error: unknown): boolean {
  if (!(error instanceof InnertubeError) || error.status !== 403) return false;
  const message = error.message.toLowerCase();
  return PLAYABILITY_REFUSAL_MARKERS.some((marker) => message.includes(marker));
}

/** Either refusal class: the network, not the track, is what failed. */
export function isPlaybackRefused(error: unknown): boolean {
  return isStreamRefused(error) || isPlayabilityRefused(error);
}

export async function assertStreamReachable(
  url: string,
  contentLength: number | undefined,
  signal?: AbortSignal,
): Promise<void> {
  const offset =
    contentLength && contentLength > PROBE_OFFSET ? PROBE_OFFSET : 0;
  // A `range` query param is not a Range request: googlevideo answers a plain
  // GET with `403`, and on web the param would land on the relay url instead of
  // the media url. The header is what both hosts actually honour.
  const response = await fetch(mediaProxyUrl(url, false, contentLength), {
    signal,
    headers: { range: `bytes=${offset}-${offset}` },
  });
  await response.body?.cancel().catch(() => undefined);
  if (!response.ok)
    throw new InnertubeError(
      `${REJECTED_PREFIX} ${response.status}`,
      response.status,
    );
}
