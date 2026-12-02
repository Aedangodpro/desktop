import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/shared/config/runtimeTarget", () => ({
  IS_WEB_TARGET: true,
  IS_DESKTOP_TARGET: false,
}));

import {
  disableDirectR2,
  isPresignedR2Url,
  mediaProxyUrl,
  noteRefusedSource,
  resetDirectR2,
} from "./proxyUrls";

const R2 =
  "https://abc123.r2.cloudflarestorage.com/audio/dQw4w9WgXcQ.webm?X-Amz-Signature=deadbeef&X-Amz-Expires=3600";
const GOOGLEVIDEO = "https://rr1---sn-abc.googlevideo.com/videoplayback?id=1";
const ORIGIN = "http://localhost:3000";

beforeEach(() => {
  resetDirectR2();
});

describe("the r2 object host", () => {
  it("is recognised on the presigned storage host only", () => {
    expect(isPresignedR2Url(R2)).toBe(true);
    expect(isPresignedR2Url(GOOGLEVIDEO)).toBe(false);
    expect(
      isPresignedR2Url("https://notr2.cloudflarestorage.com.evil.test/"),
    ).toBe(false);
    expect(isPresignedR2Url("not a url")).toBe(false);
  });
});

describe("a refused source", () => {
  it("turns a refused presigned r2 url into a relay-only session", () => {
    expect(noteRefusedSource(R2)).toBe(true);
    expect(mediaProxyUrl(R2, false, 3_433_755)).toContain("/__media?url=");
    // sticky for the tab, so a reload does not lose its first play again
    expect(sessionStorage.getItem("liner_direct_r2_disabled")).toBe("1");
  });

  it("says nothing about a host that never went direct", () => {
    expect(noteRefusedSource(GOOGLEVIDEO)).toBe(false);
    expect(mediaProxyUrl(R2, false, 1)).toBe(R2);
  });
});

describe("mediaProxyUrl", () => {
  it("lets the element play a presigned r2 object directly", () => {
    // r2 answers a page fetch with CORS headers; the relay would only add a hop
    expect(mediaProxyUrl(R2, false, 3_433_755)).toBe(R2);
  });

  it("relays every r2 object once a direct source was refused", () => {
    disableDirectR2();
    const url = mediaProxyUrl(R2, false, 3_433_755);
    expect(url).toBe(
      `${ORIGIN}/__media?url=${encodeURIComponent(R2)}&len=3433755`,
    );
  });

  it("still relays googlevideo, which has no cors", () => {
    const url = mediaProxyUrl(GOOGLEVIDEO, false, 3_433_755);
    expect(url).toContain(`${ORIGIN}/__media?url=`);
    expect(url).toContain("&len=3433755");
  });

  it("relays a raw fetch as-is, r2 or not", () => {
    expect(mediaProxyUrl(R2, true)).toBe(
      `${ORIGIN}/__media?url=${encodeURIComponent(R2)}&raw=1`,
    );
  });

  it("leaves an already-relayed url alone", () => {
    const relayed = `${ORIGIN}/__media?url=${encodeURIComponent(GOOGLEVIDEO)}`;
    expect(mediaProxyUrl(relayed)).toBe(relayed);
  });
});
