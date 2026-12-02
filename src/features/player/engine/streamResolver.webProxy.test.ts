import { afterEach, describe, expect, it, vi } from "vitest";
import type { Track } from "@/shared/types";

const mocks = vi.hoisted(() => ({
  resolveDirectAudioStream: vi.fn(),
  searchRaw: vi.fn(),
  searchSoundCloudTracks: vi.fn(),
}));

// The browser build routes every playable url through the same-origin relay.
vi.mock("@/shared/config/runtimeTarget", () => ({
  IS_WEB_TARGET: true,
  IS_DESKTOP_TARGET: false,
}));

vi.mock("@/shared/youtube", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/shared/youtube")>();
  return {
    ...actual,
    resolveDirectAudioStream: mocks.resolveDirectAudioStream,
    searchRaw: mocks.searchRaw,
  };
});

vi.mock("@/shared/media/soundcloud", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/shared/media/soundcloud")>();
  return {
    ...actual,
    searchSoundCloudTracks: mocks.searchSoundCloudTracks,
    resolveSoundCloudStream: vi.fn(),
  };
});

import {
  resetPlaybackFailureMemo,
  resolvePlaybackStream,
} from "./streamResolver";

function track(): Track {
  return {
    id: "dQw4w9WgXcQ",
    title: "Never Gonna Give You Up",
    artists: "Rick Astley",
    durationMs: 213_000,
    coverUrl: "",
    playCount: 0,
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  mocks.resolveDirectAudioStream.mockReset();
  mocks.searchRaw.mockReset();
  mocks.searchSoundCloudTracks.mockReset();
  resetPlaybackFailureMemo();
});

describe("the browser relay url", () => {
  it("carries the player's object size so the first window is a full megabyte", async () => {
    // without it the relay has to guess a 256 KiB window and probe first, four
    // times the requests for the same audio
    mocks.resolveDirectAudioStream.mockResolvedValue({
      url: "https://rr1.googlevideo.com/videoplayback?itag=251",
      mimeType: "audio/webm",
      codec: "opus",
      bitrate: 135_000,
      itag: 251,
      expiresAt: null,
      contentLength: 3_433_755,
    });
    mocks.searchSoundCloudTracks.mockResolvedValue([]);

    const stream = await resolvePlaybackStream(track());

    expect(stream.url).toContain("/__media?url=");
    expect(stream.url).toContain("&len=3433755");
  });

  it("leaves the url alone when the player did not report a size", async () => {
    mocks.resolveDirectAudioStream.mockResolvedValue({
      url: "https://rr1.googlevideo.com/videoplayback?itag=251",
      mimeType: "audio/webm",
      codec: "opus",
      bitrate: 135_000,
      itag: 251,
      expiresAt: null,
    });
    mocks.searchSoundCloudTracks.mockResolvedValue([]);

    const stream = await resolvePlaybackStream(track());

    expect(stream.url).toContain("/__media?url=");
    expect(stream.url).not.toContain("len=");
  });
});
