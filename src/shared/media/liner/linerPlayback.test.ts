import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({ token: "token" as string | null }));

vi.mock("@/shared/api/auth-session", () => ({
  getAuthSession: () => (auth.token ? { accessToken: auth.token } : null),
  getValidAccessToken: async () => auth.token,
}));
vi.mock("@/shared/api/baseUrl", () => ({ getApiBaseUrl: () => "" }));
vi.mock("@/web/proxyUrls", () => ({ mediaProxyUrl: (url: string) => url }));
vi.mock("@/shared/utils/logger", () => ({ log: () => undefined }));

import {
  resetLinerMissCache,
  resetLinerPlaybackPause,
  resolveLinerStream,
} from "./linerPlayback";

function answer(status: number, body: unknown) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response;
}

describe("liner playback lookups", () => {
  beforeEach(() => {
    auth.token = "token";
    resetLinerMissCache();
    resetLinerPlaybackPause();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("remembers a playback-not-found and skips the next lookup", async () => {
    const fetchMock = vi.fn(async () =>
      answer(404, { code: "PLAYBACK_NOT_FOUND" }),
    );
    vi.stubGlobal("fetch", fetchMock);

    expect(await resolveLinerStream("uncached001")).toBeNull();
    expect(await resolveLinerStream("uncached001")).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("does not remember a server failure", async () => {
    const fetchMock = vi.fn(async () => answer(500, { code: "BROKEN" }));
    vi.stubGlobal("fetch", fetchMock);

    expect(await resolveLinerStream("transient01")).toBeNull();
    expect(await resolveLinerStream("transient01")).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("clears the miss once a later lookup returns audio", async () => {
    let call = 0;
    const fetchMock = vi.fn(async () => {
      call += 1;
      if (call === 1) return answer(404, { code: "PLAYBACK_NOT_FOUND" });
      return answer(200, {
        url: "https://r2.example/audio",
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
        mimeType: "audio/mp4",
        size: 1024,
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    expect(await resolveLinerStream("becomes01")).toBeNull();
    // bypass the remembered miss to simulate a deliberate retry after upload
    resetLinerMissCache();
    const stream = await resolveLinerStream("becomes01");
    expect(stream?.url).toBe("https://r2.example/audio");
    // success cleared the entry, so the next play asks again
    expect(await resolveLinerStream("becomes01")).not.toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("skips the lookup entirely when signed out", async () => {
    auth.token = null;
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    expect(await resolveLinerStream("signedout1")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
