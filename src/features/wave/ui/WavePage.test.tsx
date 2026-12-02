import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { I18nProvider } from "@/languages";
import {
  playerEngine,
  type RadioStartResult,
} from "@/features/player/engine/playerEngine";
import { usePlayerStore } from "@/features/player/store/playerStore";
import WavePage from "./WavePage";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const fixture = vi.hoisted(() => ({
  liked: true,
  seed: {
    id: "dQw4w9WgXcQ",
    title: "Seed Track",
    artists: "Seed Artist",
    coverUrl: "",
    durationMs: 180_000,
    playCount: 0,
  },
}));

vi.mock("@/features/library/hooks/useLikedTracks", () => ({
  useLikedTracks: () => ({
    data: {
      tracks: fixture.liked ? [fixture.seed] : [],
      total: fixture.liked ? 1 : 0,
    },
    isLoading: false,
    error: false,
  }),
  useLikedTrackCount: () => ({
    data: fixture.liked ? 1 : 0,
    isLoading: false,
  }),
  loadLikedTracks: async () => undefined,
  subscribeLikedTracks: () => () => undefined,
  likedTracksSnapshot: () => ({ tracks: [], fromServer: false }),
}));

function mount(): { host: HTMLElement; root: Root } {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  act(() =>
    root.render(
      <I18nProvider>
        <MemoryRouter initialEntries={["/wave"]}>
          <WavePage />
        </MemoryRouter>
      </I18nProvider>,
    ),
  );
  return { host, root };
}

function startButton(host: HTMLElement): HTMLButtonElement | undefined {
  return [...host.querySelectorAll("button")].find((button) =>
    button.textContent?.includes("Start My Wave"),
  );
}

describe("My Wave", () => {
  let mounts: { host: HTMLElement; root: Root }[] = [];

  beforeEach(() => {
    fixture.liked = true;
    usePlayerStore.setState({
      currentTrack: null,
      queue: [],
      currentIndex: -1,
      playbackContext: null,
      status: "idle",
    });
    mounts = [];
  });

  afterEach(() => {
    for (const { host, root } of mounts) {
      act(() => root.unmount());
      host.remove();
    }
    vi.restoreAllMocks();
  });

  it("offers a seed from the library and starts it", async () => {
    const start = vi
      .spyOn(playerEngine, "startRadioStation")
      .mockResolvedValue({ ok: true, queued: 2 });
    const mounted = mount();
    mounts.push(mounted);

    expect(mounted.host.textContent).toContain("Seed Track");
    expect(mounted.host.textContent).toContain("Seeded from your library");
    // The animated ring lives on the home card only.
    expect(
      mounted.host.querySelectorAll('[data-wave-ring="true"]'),
    ).toHaveLength(0);
    const button = startButton(mounted.host);
    expect(button).toBeDefined();

    await act(async () => {
      button!.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(start).toHaveBeenCalledWith(
      expect.objectContaining({ id: fixture.seed.id }),
    );
  });

  it("shows a loading state until the picks arrive", async () => {
    let resolve!: (result: RadioStartResult) => void;
    const pending = new Promise<RadioStartResult>((done) => {
      resolve = done;
    });
    vi.spyOn(playerEngine, "startRadioStation").mockReturnValue(pending);
    const mounted = mount();
    mounts.push(mounted);

    await act(async () => {
      startButton(mounted.host)!.click();
      await Promise.resolve();
    });
    expect(mounted.host.textContent).toContain("Building your wave");

    await act(async () => {
      resolve({ ok: true, queued: 4 });
      await new Promise((done) => setTimeout(done, 0));
    });
    expect(mounted.host.textContent).not.toContain("Building your wave");
  });

  it("shows the error state when the radio request fails", async () => {
    vi.spyOn(playerEngine, "startRadioStation").mockResolvedValue({
      ok: false,
      queued: 0,
      error: "relay down",
    });
    const mounted = mount();
    mounts.push(mounted);

    await act(async () => {
      startButton(mounted.host)!.click();
      await new Promise((done) => setTimeout(done, 0));
    });
    expect(mounted.host.textContent).toContain("Couldn't build your wave");
    expect(mounted.host.textContent).toContain("relay down");
    expect(mounted.host.textContent).toContain("Try again");
  });

  it("keeps the station seed and up-next after the wave advances", () => {
    const second = {
      ...fixture.seed,
      id: "secondTrack",
      title: "Second Track",
    };
    const third = { ...fixture.seed, id: "thirdTrack", title: "Third Track" };
    usePlayerStore.setState({
      currentTrack: second,
      queue: [fixture.seed, second, third],
      currentIndex: 1,
      playbackContext: `radio:${fixture.seed.id}`,
      status: "playing",
    });
    const mounted = mount();
    mounts.push(mounted);

    expect(mounted.host.textContent).toContain("Your wave is playing");
    expect(mounted.host.textContent).toContain("Seed Track");
    expect(mounted.host.textContent).toContain("This wave's seed");
    expect(mounted.host.textContent).toContain("Third Track");
    expect(mounted.host.textContent).not.toContain("Second Track");
    expect(mounted.host.textContent).not.toContain("Start My Wave");
  });

  it("seeds from the current catalog track", () => {
    const current = {
      ...fixture.seed,
      id: "currentTrack",
      title: "Currently Playing",
    };
    usePlayerStore.setState({
      currentTrack: current,
      queue: [current],
      currentIndex: 0,
      playbackContext: null,
      status: "playing",
    });
    const mounted = mount();
    mounts.push(mounted);

    expect(mounted.host.textContent).toContain("Currently Playing");
    expect(mounted.host.textContent).toContain("Seeded from what is playing");
    expect(startButton(mounted.host)).toBeDefined();
  });

  it("stays idle when the start is cancelled", async () => {
    vi.spyOn(playerEngine, "startRadioStation").mockResolvedValue({
      ok: false,
      queued: 0,
      cancelled: true,
    });
    const mounted = mount();
    mounts.push(mounted);

    await act(async () => {
      startButton(mounted.host)!.click();
      await new Promise((done) => setTimeout(done, 0));
    });
    expect(mounted.host.textContent).not.toContain("Couldn't build your wave");
    expect(mounted.host.textContent).not.toContain("Building your wave");
    expect(startButton(mounted.host)).toBeDefined();
  });

  it("says starting while audio is still loading", () => {
    usePlayerStore.setState({
      currentTrack: fixture.seed,
      queue: [fixture.seed],
      currentIndex: 0,
      playbackContext: `radio:${fixture.seed.id}`,
      status: "loading",
    });
    const mounted = mount();
    mounts.push(mounted);

    expect(mounted.host.textContent).toContain("Starting your wave");
    expect(mounted.host.textContent).not.toContain("Your wave is playing");
  });

  it("does not claim playback when the engine is stopped", () => {
    const second = {
      ...fixture.seed,
      id: "secondTrack",
      title: "Second Track",
    };
    usePlayerStore.setState({
      currentTrack: second,
      queue: [fixture.seed, second],
      currentIndex: 1,
      playbackContext: `radio:${fixture.seed.id}`,
      status: "error",
    });
    const mounted = mount();
    mounts.push(mounted);

    expect(mounted.host.textContent).toContain("Your wave is ready");
    expect(mounted.host.textContent).not.toContain("Your wave is playing");
  });

  it("shows the empty state with no current track and an empty library", () => {
    fixture.liked = false;
    const mounted = mount();
    mounts.push(mounted);

    expect(mounted.host.textContent).toContain("Nothing to seed yet");
    expect(startButton(mounted.host)).toBeUndefined();
  });
});
