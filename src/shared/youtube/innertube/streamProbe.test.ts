import { describe, expect, it } from "vitest";
import { InnertubeError } from "./innertubeClient";
import {
  isPlaybackRefused,
  isPlayabilityRefused,
  isStreamRefused,
} from "./streamProbe";

describe("refusal classification", () => {
  it("treats a bot-check 403 as a playback refusal", () => {
    const botCheck = new InnertubeError(
      "Sign in to confirm you're not a bot",
      403,
    );

    expect(isPlayabilityRefused(botCheck)).toBe(true);
    expect(isPlaybackRefused(botCheck)).toBe(true);
    // It is not the stream-url class: no googlevideo probe answered.
    expect(isStreamRefused(botCheck)).toBe(false);
  });

  it("does not treat a bare LOGIN_REQUIRED (age gate) as a refusal", () => {
    expect(
      isPlayabilityRefused(
        new InnertubeError("Playability status LOGIN_REQUIRED", 403),
      ),
    ).toBe(false);
    expect(
      isPlayabilityRefused(
        new InnertubeError("Sign in to confirm your age", 403),
      ),
    ).toBe(false);
  });

  it("still treats an explicit sign-in wall as a refusal", () => {
    expect(
      isPlayabilityRefused(
        new InnertubeError(
          "Playability status LOGIN_REQUIRED: sign in to continue",
          403,
        ),
      ),
    ).toBe(true);
  });

  it("does not treat a video-specific 403 as a network refusal", () => {
    const unavailable = new InnertubeError("Video unavailable", 403);

    expect(isPlayabilityRefused(unavailable)).toBe(false);
    expect(isPlaybackRefused(unavailable)).toBe(false);
  });

  it("does not treat a non-403 playability failure as a refusal", () => {
    expect(
      isPlayabilityRefused(
        new InnertubeError("Sign in to confirm you're not a bot", 500),
      ),
    ).toBe(false);
  });

  it("keeps the rejected stream-url class separate", () => {
    const rejected = new InnertubeError("stream url rejected with 403", 403);

    expect(isStreamRefused(rejected)).toBe(true);
    expect(isPlayabilityRefused(rejected)).toBe(false);
    expect(isPlaybackRefused(rejected)).toBe(true);
  });
});
