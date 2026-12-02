import { describe, it, expect, vi } from "vitest";
import type { Track } from "@/shared/types";

const mocks = vi.hoisted(() => ({
  resolvePlaybackStream: vi.fn(),
  markLinerStreamFailed: vi.fn(),
  noteRefusedSource: vi.fn(),
}));

vi.mock("./streamResolver", () => ({
  resolvePlaybackStream: mocks.resolvePlaybackStream,
}));

// the direct-r2 decision only exists in the browser build
vi.mock("@/shared/config/runtimeTarget", () => ({
  IS_WEB_TARGET: true,
  IS_DESKTOP_TARGET: false,
}));

vi.mock("@/shared/media/liner/linerPlayback", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/shared/media/liner/linerPlayback")>();
  return { ...actual, markLinerStreamFailed: mocks.markLinerStreamFailed };
});

vi.mock("@/web/proxyUrls", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/web/proxyUrls")>();
  return { ...actual, noteRefusedSource: mocks.noteRefusedSource };
});

import { playerRuntime } from "./playerRuntime";
import { usePlayerStore } from "../store/playerStore";

const track: Track = {
  id: "t1",
  title: "Track",
  artists: "Artist",
  durationMs: 100_000,
  coverUrl: "",
  playCount: 0,
};

const DIRECT_R2 =
  "https://abc.r2.cloudflarestorage.com/audio/t1.webm?X-Amz-Signature=1";

describe("a refused direct r2 source", () => {
  it("switches the session to the relay instead of pausing r2 lookups", async () => {
    const runtime = playerRuntime as unknown as {
      audio: HTMLAudioElement;
      currentTrackId: string | null;
      attachedTrackId: string | null;
      attachedFromLiner: boolean;
      recoveryAttempts: number;
    };
    runtime.audio.src = DIRECT_R2;
    // jsdom never runs resource selection, so currentSrc has to be staged
    Object.defineProperty(runtime.audio, "currentSrc", {
      value: DIRECT_R2,
      configurable: true,
    });
    runtime.currentTrackId = track.id;
    runtime.attachedTrackId = track.id;
    runtime.attachedFromLiner = true;
    runtime.recoveryAttempts = 0;
    usePlayerStore.setState({
      status: "playing",
      currentTrack: track,
      queue: [track],
      currentIndex: 0,
      positionMs: 0,
      durationMs: track.durationMs,
      volume: 1,
      error: null,
    });
    mocks.noteRefusedSource.mockReturnValue(true);
    mocks.resolvePlaybackStream.mockResolvedValue({
      url: DIRECT_R2,
      mimeType: "audio/webm",
      codec: "opus",
      bitrate: 128_000,
      expiresAtMs: null,
    });

    Object.defineProperty(runtime.audio, "error", {
      value: { code: 4, message: "MEDIA_ERR_SRC_NOT_SUPPORTED" },
      configurable: true,
    });
    try {
      runtime.audio.dispatchEvent(new Event("error"));

      expect(mocks.noteRefusedSource).toHaveBeenCalledWith(DIRECT_R2);
      // the object still exists; only its direct url was refused
      expect(mocks.markLinerStreamFailed).not.toHaveBeenCalled();
      // the existing recovery reload re-resolves, now through the relay
      await vi.waitFor(() =>
        expect(mocks.resolvePlaybackStream).toHaveBeenCalled(),
      );
    } finally {
      Reflect.deleteProperty(runtime.audio, "error");
      Reflect.deleteProperty(runtime.audio, "currentSrc");
    }
  });
});
