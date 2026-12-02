import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  resolveWithProfile: vi.fn(),
  resolveWebRemix: vi.fn(),
  resetWebRemixSession: vi.fn(),
}));

vi.mock("./profileAudio", () => ({
  resolveWithProfile: mocks.resolveWithProfile,
}));

vi.mock("./webRemixAudio", () => ({
  resolveWebRemixAudioStream: mocks.resolveWebRemix,
  resetWebRemixSession: mocks.resetWebRemixSession,
  getWebPlayer: async () => ({
    signature_timestamp: 20_300,
    decipher: vi.fn(),
  }),
}));

import { InnertubeError } from "./innertubeClient";
import {
  resetPlaybackProfilePreference,
  resolveDirectAudioStream,
  STREAMS_REFUSED_MESSAGE,
} from "./innertubeAudio";

beforeEach(() => {
  mocks.resolveWithProfile.mockReset();
  mocks.resolveWebRemix.mockReset();
  mocks.resetWebRemixSession.mockReset();
  resetPlaybackProfilePreference();
});

const stream = {
  url: "https://rr1.googlevideo.com/videoplayback?itag=251",
  mimeType: "audio/webm",
  codec: "opus" as const,
  bitrate: 135_000,
  itag: 251,
  expiresAt: null,
};

describe("the two client paths", () => {
  it("asks the app clients while the token path is still minting", async () => {
    // the mint never answers: the app clients must not wait for it
    mocks.resolveWebRemix.mockReturnValue(new Promise(() => undefined));
    mocks.resolveWithProfile.mockResolvedValue(stream);

    await expect(resolveDirectAudioStream("dQw4w9WgXcQ")).resolves.toBe(stream);
    expect(mocks.resolveWithProfile).toHaveBeenCalled();
  });

  it("cancels the token path when the app clients win", async () => {
    let remixSignal: AbortSignal | undefined;
    // The mint would otherwise run to completion for a track that already
    // plays, and its failure would count towards the 5-minute pause.
    mocks.resolveWebRemix.mockImplementation(
      (_videoId: string, options: { signal?: AbortSignal }) => {
        remixSignal = options.signal;
        return new Promise(() => undefined);
      },
    );
    mocks.resolveWithProfile.mockResolvedValue(stream);

    await resolveDirectAudioStream("dQw4w9WgXcQ");

    expect(remixSignal).toBeDefined();
    expect(remixSignal?.aborted).toBe(true);
    expect(mocks.resetWebRemixSession).not.toHaveBeenCalled();
  });

  it("ignores a refusal from the token path after another client already won", async () => {
    let rejectRemix: (error: unknown) => void = () => undefined;
    const remix = new Promise((_, reject) => {
      rejectRemix = reject;
    });
    mocks.resolveWebRemix.mockReturnValue(remix);
    mocks.resolveWithProfile.mockResolvedValue(stream);
    const onFirstRefusal = vi.fn();

    await expect(
      resolveDirectAudioStream("dQw4w9WgXcQ", { onFirstRefusal }),
    ).resolves.toBe(stream);

    // the losing path answers after the winner: it must not start a hedge for
    // a track that is already playing
    rejectRemix(new InnertubeError("Sign in to confirm you're not a bot", 403));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(onFirstRefusal).not.toHaveBeenCalled();
  });
});

describe("the first-refusal signal", () => {
  it("fires once for a bot-check 403 and reports the sweep as refused", async () => {
    const botCheck = new InnertubeError(
      "Sign in to confirm you're not a bot",
      403,
    );
    mocks.resolveWebRemix.mockRejectedValue(botCheck);
    mocks.resolveWithProfile.mockRejectedValue(botCheck);
    const onFirstRefusal = vi.fn();

    await expect(
      resolveDirectAudioStream("dQw4w9WgXcQ", { onFirstRefusal }),
    ).rejects.toThrow(STREAMS_REFUSED_MESSAGE);

    // WEB_REMIX is tried twice, then each profile; the signal is once.
    expect(onFirstRefusal).toHaveBeenCalledTimes(1);
  });

  it("stays silent for a video-specific refusal that another upload could play", async () => {
    const unavailable = new InnertubeError("Video unavailable", 403);
    mocks.resolveWebRemix.mockRejectedValue(unavailable);
    mocks.resolveWithProfile.mockRejectedValue(unavailable);
    const onFirstRefusal = vi.fn();

    const attempt = resolveDirectAudioStream("dQw4w9WgXcQ", {
      onFirstRefusal,
    });

    await expect(attempt).rejects.toThrow("Direct audio resolution failed");
    expect(onFirstRefusal).not.toHaveBeenCalled();
  });
});
