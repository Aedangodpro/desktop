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
