import type { IncomingMessage, ServerResponse } from "node:http";
import { Readable } from "node:stream";
import { needsOpenCors } from "../../../electron/cors";
import {
  API_RELAY_HOSTS,
  INNERTUBE_PROXY_PREFIX,
  MEDIA_PROXY_PREFIX,
} from "../proxyPaths";

/**
 * Same-origin relay for media and Innertube traffic in the browser build.
 *
 * Electron makes these hosts usable by rewriting CORS in the main process
 * (`electron/cors.ts`). A page cannot do that, and both of these refuse to talk
 * to a browser origin directly:
 *
 * - `music.youtube.com/youtubei/v1/*` answers an OPTIONS preflight with `403`
 *   and no `access-control-*` headers, so every Innertube call, search and
 *   player lookup included, fails as a CORS error.
 * - `*.googlevideo.com` sends no CORS headers either, so neither the reachability
 *   probe nor `<audio crossorigin="anonymous">` (needed for the Web Audio
 *   effects graph) can load a stream.
 *
 * The relay keeps the page same-origin:
 *
 *   GET  /__media?url=<encoded https url>   -> the media host
 *   POST /__yt/<host>/<path>?<query>        -> https://<host>/<path>
 *
 * It is a byte pipe, not a cache or a shim: statuses, content types and the
 * bytes themselves pass through, and only hosts on the desktop CORS allowlist
 * are reachable. The one thing it must interpret is the range: googlevideo
 * refuses an open-ended one, so a bounded window is chosen that fits the
 * object. A range-less request (a SoundCloud HLS segment, an import fetch) is
 * forwarded whole, because a window would silently truncate it.
 */

export interface MediaRelayOptions {
  log?: (message: string) => void;
}

export type MediaRelayHandler = (
  req: IncomingMessage,
  res: ServerResponse,
) => Promise<boolean>;

const INNERTUBE_HOSTS = new Set([
  "www.youtube.com",
  "music.youtube.com",
  "youtubei.googleapis.com",
  // BotGuard: the page cannot fetch its interpreter or a PO token cross-origin
  "jnn-pa.googleapis.com",
]);

/** hosts reached for one narrow purpose only */
const INNERTUBE_PATH_PREFIXES = new Map([
  ["www.google.com", ["/js/bg/", "/js/th/"]],
]);

const HOP_BY_HOP = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
]);

/** The page's own identity is meaningless upstream and trips CORS/host checks. */
const PAGE_HEADERS = new Set([
  "origin",
  "referer",
  "cookie",
  "host",
  "content-length",
  "accept-encoding",
]);

/**
 * Chromium tags every request with client hints. Innertube clients are native
 * apps, so a hint set sent next to `x-youtube-client-name` describes a browser
 * claiming to be an app: YouTube answers that mismatch with "Sign in to confirm
 * you're not a bot" on every video, even though the same request without hints
 * plays. The desktop main process forwards none of them either.
 */
const BROWSER_HINT_HEADERS = new Set([
  "sec-fetch-dest",
  "sec-fetch-mode",
  "sec-fetch-site",
  "sec-fetch-user",
  "priority",
  "dnt",
  "sec-gpc",
  "x-client-data",
]);

function isBrowserHint(header: string): boolean {
  return BROWSER_HINT_HEADERS.has(header) || header.startsWith("sec-ch-ua");
}

/**
 * googlevideo answers a range-less request, an open-ended `bytes=0-`, and a
 * range that runs past the end of the file with `403`; only a bounded range
 * inside the file answers `206`. A media element opens with exactly
 * `bytes=0-`, so the relay must turn that into a bounded window.
 *
 * A bounded ask from the element is passed through as it is (up to this cap):
 * capping every request at 256 KiB turned one 1 MiB ask into four round trips
 * and gave playback a 256 KiB lead, which is what stalled the buffer. The cap
 * bounds the work per request, not googlevideo: the body is streamed.
 */
export const UPSTREAM_RANGE_MAX_BYTES = 4 * 1024 * 1024;
/** An open-ended ask is served in these windows once the object's size is known. */
const OPEN_RANGE_BYTES = 1024 * 1024;
/**
 * Before the size is known, ask for a window small enough to fit in any audio
 * file. A guessed window that runs past the end is refused with 403 or 416;
 * `handleMedia` then learns the real size with one probe and retries, so a
 * short clip pays for that probe and an ordinary track does not.
 */
const GUESS_RANGE_BYTES = 256 * 1024;
const ANY_RANGE = /^bytes=(\d+)-(\d*)$/;
const CONTENT_RANGE_TOTAL = /^bytes \d+-\d+\/(\d+)$/i;

/**
 * A signed media URL always points at the same object, so its total size is
 * stable for the life of the URL. Remembering it turns every range after the
 * first one (a seek, or the next buffer window) from two upstream requests into
 * one. The key includes the signature, so a rotated URL simply misses.
 */
const TOTAL_CACHE_TTL_MS = 10 * 60_000;
const TOTAL_CACHE_LIMIT = 64;
const totalCache = new Map<string, { total: number; at: number }>();

/** Testing/diagnostics hook; production never needs to clear it. */
export function clearMediaRelayTotalCache(): void {
  totalCache.clear();
}

function rememberTotal(key: string, total: number): void {
  totalCache.delete(key);
  totalCache.set(key, { total, at: Date.now() });
  while (totalCache.size > TOTAL_CACHE_LIMIT) {
    const oldest = totalCache.keys().next().value;
    if (oldest === undefined) break;
    totalCache.delete(oldest);
  }
}

async function contentTotal(
  target: URL,
  offset: number,
  force = false,
): Promise<number | null> {
  const key = target.toString();
  if (!force) {
    const cached = cachedTotal(target);
    if (cached !== null) return cached;
  }

  try {
    const probe = await fetch(target, {
      headers: {
        range: `bytes=${offset}-${offset}`,
        "accept-encoding": "identity",
      },
    });
    await probe.body?.cancel().catch(() => undefined);
    const total = CONTENT_RANGE_TOTAL.exec(
      probe.headers.get("content-range") ?? "",
    )?.[1];
    if (!total) return null;
    const size = Number(total);
    rememberTotal(key, size);
    return size;
  } catch {
    return null;
  }
}

interface RequestedRange {
  start: number;
  end: number | null;
}

function parseRequestedRange(
  header: string | null | undefined,
): RequestedRange {
  const parsed = header ? ANY_RANGE.exec(header.trim()) : null;
  if (!parsed) return { start: 0, end: null };
  return {
    start: Number(parsed[1]),
    end: parsed[2] ? Number(parsed[2]) : null,
  };
}

function cachedTotal(target: URL): number | null {
  const key = target.toString();
  const cached = totalCache.get(key);
  if (!cached) return null;
  if (Date.now() - cached.at >= TOTAL_CACHE_TTL_MS) {
    totalCache.delete(key);
    return null;
  }
  // refresh insertion order so the limit evicts the least recently used URL
  totalCache.delete(key);
  totalCache.set(key, cached);
  return cached.total;
}

/**
 * What the relay knows about the object's size: a size an earlier answer or
 * probe observed, or the value the player sent with the url (its player
 * response carries it). An observed size wins: `content-range` comes from the
 * object itself, while a player response can be stale, and a wrong value must
 * not cap every later window short. Null means this request must discover it.
 */
function knownTotal(target: URL, declared: string | null): number | null {
  const observed = cachedTotal(target);
  if (observed !== null) return observed;
  if (declared !== null) {
    const size = Number(declared);
    if (Number.isFinite(size) && size > 0 && size <= 2 ** 40) return size;
  }
  return null;
}

function plannedRange(requested: RequestedRange, total: number | null): string {
  const { start } = requested;
  const lastByte = total !== null ? Math.max(start, total - 2) : null;
  const wanted = requested.end !== null ? requested.end - start : null;
  const windowEnd =
    wanted !== null && wanted >= 0
      ? start + Math.min(wanted, UPSTREAM_RANGE_MAX_BYTES - 1)
      : start + (total !== null ? OPEN_RANGE_BYTES : GUESS_RANGE_BYTES) - 1;
  // A range that runs to the final byte is treated as a whole-file download
  // and refused, so keep one byte in reserve; the player reads the real total
  // from `content-range` and asks for the next window itself.
  const end = lastByte !== null ? Math.min(windowEnd, lastByte) : windowEnd;
  return `bytes=${start}-${Math.max(start, end)}`;
}

function responseTotal(response: Response): number | null {
  const total = CONTENT_RANGE_TOTAL.exec(
    response.headers.get("content-range") ?? "",
  )?.[1];
  if (!total) return null;
  const size = Number(total);
  return Number.isFinite(size) ? size : null;
}

const LOGGED_MEDIA_HEADERS = [
  "content-type",
  "content-length",
  "content-range",
  "accept-ranges",
  "last-modified",
  "etag",
  "cache-control",
];

function sendJson(
  res: ServerResponse,
  status: number,
  body: Record<string, unknown>,
): void {
  const text = JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": String(Buffer.byteLength(text)),
    "cache-control": "no-store",
  });
  res.end(text);
}

function readRequestBody(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

function pipeBody(res: ServerResponse, body: ReadableStream<Uint8Array>): void {
  const stream = Readable.fromWeb(
    body as unknown as Parameters<typeof Readable.fromWeb>[0],
  );
  stream.on("error", () => res.destroy());
  res.on("close", () => stream.destroy());
  stream.pipe(res);
}

/**
 * Import endpoints the page cannot call itself.
 *
 * Spotify's embed page, web-player secret, token and server time answer no
 * CORS headers, and the client token is a POST. They are fetched byte-for-byte
 * (no Range) through the same relay; only these hosts may use that path.
 */
const RAW_RELAY_HOSTS = [
  "open.spotify.com",
  "open.spotifycdn.com",
  "clienttoken.spotify.com",
];
const RAW_BODY_LIMIT_BYTES = 64 * 1024;

function isRawRelayHost(hostname: string): boolean {
  return RAW_RELAY_HOSTS.some(
    (host) => hostname === host || hostname.endsWith(`.${host}`),
  );
}

async function handleRawMedia(
  req: IncomingMessage,
  res: ServerResponse,
  parsed: URL,
  log: (message: string) => void,
): Promise<boolean> {
  const method = (req.method ?? "GET").toUpperCase();
  if (method !== "GET" && method !== "HEAD" && method !== "POST") {
    sendJson(res, 405, {
      code: "MEDIA_PROXY_METHOD_REFUSED",
      message: "That method is not relayed.",
    });
    return true;
  }
  // the only POST in this path mints a client token; nothing else needs a body
  if (method === "POST" && parsed.hostname !== "clienttoken.spotify.com") {
    sendJson(res, 403, {
      code: "MEDIA_PROXY_HOST_REFUSED",
      message: "That host does not accept posts.",
    });
    return true;
  }
  const body = method === "POST" ? await readRequestBody(req) : undefined;
  if (body && body.length > RAW_BODY_LIMIT_BYTES) {
    sendJson(res, 413, {
      code: "MEDIA_PROXY_BODY_TOO_LARGE",
      message: "That request body is too large.",
    });
    return true;
  }

  const headers: Record<string, string> = {};
  for (const name of ["accept", "content-type"]) {
    const value = req.headers[name];
    if (typeof value === "string") headers[name] = value;
  }

  const startedAt = Date.now();
  let upstream: Response;
  try {
    upstream = await fetch(parsed, {
      method,
      headers,
      ...(body && body.length ? { body: new Uint8Array(body) } : {}),
      redirect: "follow",
    });
  } catch (error) {
    log(
      `[media-proxy] ${method} ${parsed.hostname} unreachable: ${String(error)}`,
    );
    sendJson(res, 502, {
      code: "MEDIA_PROXY_UNREACHABLE",
      message: "The media host could not be reached.",
    });
    return true;
  }

  const out: Record<string, string> = { ...corsHeaders() };
  for (const name of ["content-type", "cache-control"]) {
    const value = upstream.headers.get(name);
    if (value) out[name] = value;
  }

  log(
    `[media-proxy:raw] ${method} ${parsed.hostname}${parsed.pathname} -> ${upstream.status} ${Date.now() - startedAt}ms`,
  );

  res.writeHead(upstream.status, out);
  if (method === "HEAD" || !upstream.body) {
    res.end();
    return true;
  }
  pipeBody(res, upstream.body);
  return true;
}

function corsHeaders(): Record<string, string> {
  return {
    "access-control-allow-origin": "*",
    "access-control-expose-headers": "*",
    "cross-origin-resource-policy": "cross-origin",
  };
}

async function handleMedia(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
  log: (message: string) => void,
): Promise<boolean> {
  const target = url.searchParams.get("url");
  if (!target) {
    sendJson(res, 400, {
      code: "MEDIA_PROXY_NO_URL",
      message: "A media url is required.",
    });
    return true;
  }

  let parsed: URL;
  try {
    parsed = new URL(target);
  } catch {
    sendJson(res, 400, {
      code: "MEDIA_PROXY_BAD_URL",
      message: "The media url is not valid.",
    });
    return true;
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    sendJson(res, 400, {
      code: "MEDIA_PROXY_BAD_PROTOCOL",
      message: "Only http(s) media urls are relayed.",
    });
    return true;
  }

  if (!needsOpenCors(parsed.toString(), true)) {
    log(`[media-proxy] refused host ${parsed.hostname}`);
    sendJson(res, 403, {
      code: "MEDIA_PROXY_HOST_REFUSED",
      message: "That host is not relayed.",
    });
    return true;
  }

  if (url.searchParams.get("raw") === "1") {
    if (!isRawRelayHost(parsed.hostname)) {
      sendJson(res, 403, {
        code: "MEDIA_PROXY_HOST_REFUSED",
        message: "That host is not relayed raw.",
      });
      return true;
    }
    return handleRawMedia(req, res, parsed, log);
  }

  const method = req.method === "HEAD" ? "HEAD" : "GET";
  // explicit start/end lets the chunked downloader ask for exact windows, since
  // a query param cannot carry a Range header through a media element
  const start = url.searchParams.get("start");
  const end = url.searchParams.get("end");
  const explicitStart = start !== null ? Number(start) : Number.NaN;
  const explicitEnd = end !== null ? Number(end) : Number.NaN;
  const requested: RequestedRange =
    Number.isFinite(explicitStart) && Number.isFinite(explicitEnd)
      ? { start: explicitStart, end: explicitEnd }
      : parseRequestedRange(
          typeof req.headers.range === "string" ? req.headers.range : undefined,
        );
  const declaredLength = url.searchParams.get("len");
  let total = knownTotal(parsed, declaredLength);
  // A caller that asked for no bytes at all wants the whole object. Only the
  // player sends a range; the HLS downloader and the import fetches do not,
  // even when the url carries a size hint.
  const rangeRequested =
    typeof req.headers.range === "string" || start !== null;
  const headers: Record<string, string> = { "accept-encoding": "identity" };
  if (rangeRequested) headers.range = plannedRange(requested, total);
  // the range actually sent upstream, for the log below (a retry replaces it)
  let usedRange = headers.range ?? "";
  if (typeof req.headers["if-range"] === "string")
    headers["if-range"] = req.headers["if-range"];

  const startedAt = Date.now();
  let upstream: Response;
  try {
    upstream = await fetch(parsed, { method, headers, redirect: "follow" });
  } catch (error) {
    log(
      `[media-proxy] ${method} ${parsed.hostname} unreachable: ${String(error)}`,
    );
    sendJson(res, 502, {
      code: "MEDIA_PROXY_UNREACHABLE",
      message: "The media host could not be reached.",
    });
    return true;
  }

  if (rangeRequested && (upstream.status === 403 || upstream.status === 416)) {
    // The window did not fit the object: a guessed one ran past the end, or the
    // size the player declared was stale. Learn the real size once and ask
    // again inside it.
    const probed = await contentTotal(parsed, requested.start, true);
    if (probed !== null) {
      total = probed;
      const retryHeaders = {
        ...headers,
        range: plannedRange(requested, total),
      };
      usedRange = retryHeaders.range ?? "";
      await upstream.body?.cancel().catch(() => undefined);
      try {
        upstream = await fetch(parsed, {
          method,
          headers: retryHeaders,
          redirect: "follow",
        });
      } catch {
        // the retry failed; report what the first attempt said
      }
    }
  }

  // Every answer carries the object's size; remembering it means no later
  // request for this url has to probe for it.
  const reported = responseTotal(upstream);
  if (reported !== null) rememberTotal(parsed.toString(), reported);

  const out: Record<string, string> = { ...corsHeaders() };
  for (const name of LOGGED_MEDIA_HEADERS) {
    const value = upstream.headers.get(name);
    if (value) out[name] = value;
  }

  log(
    `[media-proxy] ${method} ${parsed.hostname}${parsed.pathname} range=${usedRange || "-"} -> ${upstream.status} ${Date.now() - startedAt}ms`,
  );

  res.writeHead(upstream.status, out);
  if (method === "HEAD" || !upstream.body) {
    res.end();
    return true;
  }
  pipeBody(res, upstream.body);
  return true;
}

async function handleInnertube(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
  log: (message: string) => void,
): Promise<boolean> {
  const rest = url.pathname.slice(INNERTUBE_PROXY_PREFIX.length + 1);
  const slash = rest.indexOf("/");
  const host = slash === -1 ? "" : rest.slice(0, slash);
  const pathPrefixes = INNERTUBE_PATH_PREFIXES.get(host);
  // SoundCloud's API sends no CORS headers either, and it is read through the
  // same byte pipe (any path: its calls are all GETs under the host root).
  const apiHost = API_RELAY_HOSTS.has(host);
  if (!host || (!INNERTUBE_HOSTS.has(host) && !apiHost && !pathPrefixes)) {
    sendJson(res, 403, {
      code: "INNERTUBE_PROXY_HOST_REFUSED",
      message: "That host is not relayed.",
    });
    return true;
  }

  const method = (req.method ?? "GET").toUpperCase();
  const path = `/${rest.slice(slash + 1)}${url.search}`;
  if (pathPrefixes && !pathPrefixes.some((prefix) => path.startsWith(prefix))) {
    sendJson(res, 403, {
      code: "INNERTUBE_PROXY_PATH_REFUSED",
      message: "That path is not relayed.",
    });
    return true;
  }
  const bodyless = method === "GET" || method === "HEAD";
  const body = bodyless ? Buffer.alloc(0) : await readRequestBody(req);

  const headers: Record<string, string> = {};
  let nativeUserAgent: string | undefined;
  for (const [name, value] of Object.entries(req.headers)) {
    const lower = name.toLowerCase();
    if (value === undefined) continue;
    if (lower === "x-liner-user-agent") {
      nativeUserAgent = Array.isArray(value) ? value[0] : value;
      continue;
    }
    if (HOP_BY_HOP.has(lower) || PAGE_HEADERS.has(lower)) continue;
    if (isBrowserHint(lower)) continue;
    headers[lower] = Array.isArray(value) ? value.join(", ") : value;
  }
  // the renderer asks for a client's own user agent the way it does on the
  // desktop, where the main process swaps it into the real header
  if (nativeUserAgent) headers["user-agent"] = nativeUserAgent;
  headers.host = host;
  // Innertube rejects some clients unless the request looks like it came from
  // the site that owns the endpoint.
  headers.origin = `https://${host}`;
  headers.referer = `https://${host}/`;
  if (body.length) headers["content-length"] = String(body.length);

  const startedAt = Date.now();
  let upstream: Response;
  try {
    upstream = await fetch(`https://${host}${path}`, {
      method,
      headers,
      ...(body.length ? { body: new Uint8Array(body) } : {}),
      redirect: "follow",
      signal: AbortSignal.timeout(30_000),
    });
  } catch (error) {
    log(`[innertube-proxy] ${method} ${host}${path} failed: ${String(error)}`);
    sendJson(res, 502, {
      code: "INNERTUBE_PROXY_UNREACHABLE",
      message: "YouTube could not be reached.",
    });
    return true;
  }

  const out: Record<string, string> = { ...corsHeaders() };
  const contentType = upstream.headers.get("content-type");
  if (contentType) out["content-type"] = contentType;
  const cacheControl = upstream.headers.get("cache-control");
  if (cacheControl) out["cache-control"] = cacheControl;

  log(
    `[innertube-proxy] ${method} ${host}${path.split("?")[0]} -> ${upstream.status} ${Date.now() - startedAt}ms`,
  );

  res.writeHead(upstream.status, out);
  if (method === "HEAD" || !upstream.body) {
    res.end();
    return true;
  }
  pipeBody(res, upstream.body);
  return true;
}

export function createMediaRelay(
  options: MediaRelayOptions = {},
): MediaRelayHandler {
  const log = options.log ?? (() => {});

  return async function handle(req, res) {
    const raw = req.url ?? "/";
    const url = new URL(raw, "http://relay.local");
    if (url.pathname === MEDIA_PROXY_PREFIX)
      return handleMedia(req, res, url, log);
    if (
      url.pathname === INNERTUBE_PROXY_PREFIX ||
      url.pathname.startsWith(`${INNERTUBE_PROXY_PREFIX}/`)
    )
      return handleInnertube(req, res, url, log);
    return false;
  };
}
