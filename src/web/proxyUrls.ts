import { IS_WEB_TARGET } from "@/shared/config/runtimeTarget";
import {
  API_RELAY_HOSTS,
  INNERTUBE_PROXY_PREFIX,
  MEDIA_PROXY_PREFIX,
} from "./proxyPaths";

/**
 * Rewrites hosts that refuse CORS onto the web build's own origin, and leaves
 * the ones that answer CORS on their real host.
 *
 * On the desktop these requests go straight out: Electron adds the response
 * headers in the main process. In a browser, a host that sends no CORS headers
 * (googlevideo, the Innertube API) must pass through the relay in
 * `src/web/server/mediaRelay.ts`, or the request never leaves the page. A
 * presigned R2 object does answer a page fetch, so `mediaProxyUrl` keeps it
 * direct unless a refused source switched this session back to the relay.
 */

function pageOrigin(): string {
  return typeof window !== "undefined" ? window.location.origin : "";
}

/**
 * A presigned R2 object answers a page fetch with CORS headers, so the element
 * can play it directly. The relay would add a whole hop to the one request on
 * the critical path (and, on a hosted preview, the tunnel in front of it), for
 * an object no other player has to fetch twice.
 *
 * It stays the fallback: a bucket without CORS refuses the direct source, the
 * audio element reports an error, and every later R2 url in this session goes
 * back through the relay.
 */
const R2_OBJECT_HOST = /(^|\.)r2\.cloudflarestorage\.com$/;
const DIRECT_R2_DISABLED_KEY = "liner_direct_r2_disabled";

function tabStorage(): Storage | null {
  try {
    return typeof sessionStorage !== "undefined" ? sessionStorage : null;
  } catch {
    return null;
  }
}

// Sticky for the tab: a bucket that refused a direct source is not asked again
// after a reload, so the user does not lose the first play of every session.
let directR2Disabled = tabStorage()?.getItem(DIRECT_R2_DISABLED_KEY) === "1";

export function isPresignedR2Url(url: string): boolean {
  try {
    return R2_OBJECT_HOST.test(new URL(url).host);
  } catch {
    return false;
  }
}

/** After a refused direct source, relay every R2 object for this tab. */
export function disableDirectR2(): void {
  directR2Disabled = true;
  try {
    tabStorage()?.setItem(DIRECT_R2_DISABLED_KEY, "1");
  } catch {
    // private mode with storage disabled: the flag still holds in memory
  }
}

/**
 * Records the source the element refused. Returns true when it was a direct R2
 * url, which the caller uses to keep the object's lookup alive — the header was
 * the problem, not the object.
 */
export function noteRefusedSource(url: string): boolean {
  if (!isPresignedR2Url(url)) return false;
  disableDirectR2();
  return true;
}

/** Exported for tests. */
export function resetDirectR2(): void {
  directR2Disabled = false;
  try {
    tabStorage()?.removeItem(DIRECT_R2_DISABLED_KEY);
  } catch {
    // nothing to clear
  }
}

export function mediaProxyUrl(
  url: string,
  raw = false,
  contentLength?: number,
): string {
  if (!IS_WEB_TARGET || !url.startsWith("http")) return url;
  const prefix = `${pageOrigin()}${MEDIA_PROXY_PREFIX}`;
  if (url.startsWith(prefix)) return url;
  // Raw relays fetch a document or API answer as-is: the ranged path would
  // truncate HTML/JS to one window and cannot carry a POST body.
  if (raw) {
    return `${prefix}?url=${encodeURIComponent(url)}&raw=1`;
  }
  if (!directR2Disabled && isPresignedR2Url(url)) return url;
  const relayed = `${prefix}?url=${encodeURIComponent(url)}`;
  // The relay needs the object's size to pick a range that fits it, and a
  // probe request to learn that size is a whole extra round trip before the
  // first byte. The player already has it from the player response, so it
  // travels with the url instead.
  return contentLength && contentLength > 0
    ? `${relayed}&len=${Math.floor(contentLength)}`
    : relayed;
}

/**
 * Rewrites a host the relay only forwards on `/__yt` (no browser CORS), such
 * as SoundCloud's API. Other urls are returned untouched.
 */
export function apiRelayUrl(url: string): string {
  if (!IS_WEB_TARGET) return url;
  try {
    const parsed = new URL(url);
    if (!API_RELAY_HOSTS.has(parsed.host)) return url;
    return `${pageOrigin()}${INNERTUBE_PROXY_PREFIX}/${parsed.host}${parsed.pathname}${parsed.search}`;
  } catch {
    return url;
  }
}

export function innertubeProxyUrl(url: string): string {
  if (!IS_WEB_TARGET) return url;
  try {
    const parsed = new URL(url);
    return `${pageOrigin()}${INNERTUBE_PROXY_PREFIX}/${parsed.host}${parsed.pathname}${parsed.search}`;
  } catch {
    return url;
  }
}
