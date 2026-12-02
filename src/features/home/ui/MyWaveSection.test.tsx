import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { I18nProvider } from "@/languages";
import { playerEngine } from "@/features/player/engine/playerEngine";
import { usePlayerStore } from "@/features/player/store/playerStore";
import MyWaveSection from "./MyWaveSection";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const fixture = vi.hoisted(() => ({
  seed: {
    id: "dQw4w9WgXcQ",
    title: "Seed Track",
    artists: "Seed Artist",
    coverUrl: "",
    durationMs: 180_000,
    playCount: 0,
  },
  liked: {
    id: "liked-track",
    title: "Liked Track",
    artists: "Liked Artist",
    coverUrl: "",
    durationMs: 200_000,
    playCount: 0,
  },
}));

const likedState = vi.hoisted(() => ({
  tracks: [] as Array<{
    id: string;
    title: string;
    artists: string;
    coverUrl: string;
    durationMs: number;
    playCount: number;
  }>,
}));

vi.mock("@/features/library/hooks/useLikedTracks", () => ({
  useLikedTracks: () => ({
    data: { tracks: likedState.tracks, total: likedState.tracks.length },
    isLoading: false,
  }),
}));

function mount(seed: typeof fixture.seed | null): {
  host: HTMLElement;
  root: Root;
} {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  act(() =>
    root.render(
      <I18nProvider>
        <MemoryRouter>
          <MyWaveSection fallbackSeed={seed} />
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

describe("home My Wave card", () => {
  let mounted: { host: HTMLElement; root: Root } | undefined;

  beforeEach(() => {
    likedState.tracks = [];
    usePlayerStore.setState({
      currentTrack: null,
      queue: [],
      currentIndex: -1,
      playbackContext: null,
      status: "idle",
    });
  });

  afterEach(() => {
    if (mounted) {
      act(() => mounted!.root.unmount());
      mounted.host.remove();
      mounted = undefined;
    }
    vi.restoreAllMocks();
  });

  it("uses the chart seed and starts the station from home", async () => {
    const start = vi
      .spyOn(playerEngine, "startRadioStation")
      .mockResolvedValue({ ok: true, queued: 3 });
    mounted = mount(fixture.seed);

    expect(mounted.host.textContent).toContain("My Wave");
    expect(mounted.host.textContent).toContain("Seed Track");
    const rings = mounted.host.querySelectorAll('[data-wave-ring="true"]');
    expect(rings).toHaveLength(1);
    expect(rings[0]?.getAttribute("aria-hidden")).toBe("true");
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

  it("prefers a liked catalog track over the chart fallback", () => {
    likedState.tracks = [{ ...fixture.liked }];
    mounted = mount(fixture.seed);

    expect(mounted.host.textContent).toContain("Liked Track");
    expect(mounted.host.textContent).not.toContain("Seed Track");
  });

  it("ignores an unhydrated optimistic like and keeps the chart fallback", () => {
    likedState.tracks = [{ ...fixture.liked, title: "", artists: "" }];
    mounted = mount(fixture.seed);

    expect(mounted.host.textContent).toContain("Seed Track");
    expect(mounted.host.textContent).not.toContain("Nothing to seed yet");
  });

  it("announces a failed start and offers a retry", async () => {
    vi.spyOn(playerEngine, "startRadioStation").mockResolvedValue({
      ok: false,
      queued: 0,
      error: "No picks came back",
    });
    mounted = mount(fixture.seed);

    const button = startButton(mounted.host);
    expect(button).toBeDefined();
    await act(async () => {
      button!.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    const alert = mounted.host.querySelector('[role="alert"]');
    expect(alert?.textContent).toContain("Couldn't build your wave");
    expect(mounted.host.textContent).toContain("Try again");
  });

  it("explains the empty state instead of offering a broken start", () => {
    mounted = mount(null);

    expect(mounted.host.textContent).toContain("Nothing to seed yet");
    expect(startButton(mounted.host)?.disabled).toBe(true);
  });
});
