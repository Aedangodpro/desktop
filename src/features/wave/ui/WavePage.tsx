import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { PlayFill, WaveLine } from "@mingcute/react";
import Button from "@/shared/ui/Button";
import { CoverImage } from "@/features/covers";
import { useLikedTracks } from "@/features/library/hooks";
import { isLocalTrackId } from "@/shared/media/local";
import { playerEngine } from "@/features/player/engine/playerEngine";
import { radioSeedId } from "@/features/player/engine/radioMode";
import { usePlayerStore } from "@/features/player/store/playerStore";
import { useTranslation } from "@/languages";
import type { Track } from "@/shared/types";

type Phase = "idle" | "starting" | "error";

/**
 * My Wave: one station, seeded from the track that is playing or from the
 * first catalog track in the library. The queue, playback and radio refill all
 * belong to the player engine, so leaving this page does not stop the wave.
 */
export default function WavePage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const current = usePlayerStore((state) => state.currentTrack);
  const queue = usePlayerStore((state) => state.queue);
  const currentIndex = usePlayerStore((state) => state.currentIndex);
  const playbackContext = usePlayerStore((state) => state.playbackContext);
  const playbackStatus = usePlayerStore((state) => state.status);
  const { data: liked, isLoading } = useLikedTracks();
  const [phase, setPhase] = useState<Phase>("idle");
  const [errorText, setErrorText] = useState<string | null>(null);

  const remoteLiked = useMemo(
    () => liked.tracks.filter((track) => !isLocalTrackId(track.id)),
    [liked.tracks],
  );
  // A station keeps its seed in the context. Once it advances, the seed is no
  // longer the current track, so read it from the stable queue head instead of
  // from `currentTrack`; otherwise the page would offer a fresh wave while the
  // old one is still playing.
  const stationSeedId = radioSeedId(playbackContext);
  const stationSeed = useMemo<Track | null>(() => {
    if (!stationSeedId) return null;
    return queue.find((track) => track.id === stationSeedId) ?? null;
  }, [queue, stationSeedId]);
  const seed = useMemo<Track | null>(() => {
    if (stationSeed) return stationSeed;
    if (current && !isLocalTrackId(current.id)) return current;
    return remoteLiked[0] ?? null;
  }, [stationSeed, current, remoteLiked]);

  const active = Boolean(stationSeed);
  const upcomingStart = Math.max(0, currentIndex + 1);
  const queued = Math.max(0, queue.length - upcomingStart);
  const upNext = queue.slice(upcomingStart, upcomingStart + 4);
  const fromCurrent = Boolean(seed && current && seed.id === current.id);
  const seedLabel = fromCurrent
    ? "wave.current_seed"
    : active
      ? "wave.station_seed"
      : "wave.library_seed";
  // The station can outlive a failed or paused audio load. Only claim it is
  // playing while the engine is actually loading/playing; otherwise the dock
  // may be showing an error or a pause while this card says "playing".
  const readyLabel =
    playbackStatus === "playing"
      ? "wave.ready"
      : playbackStatus === "loading"
        ? "wave.ready_starting"
        : "wave.ready_paused";
  const localOnly = !seed && Boolean(current && isLocalTrackId(current.id));

  const start = async () => {
    if (!seed || phase === "starting") return;
    setPhase("starting");
    setErrorText(null);
    const result = await playerEngine.startRadioStation(seed);
    if (result.cancelled) {
      setPhase("idle");
      return;
    }
    if (!result.ok) {
      setErrorText(result.error ?? null);
      setPhase("error");
      return;
    }
    setPhase("idle");
  };

  if (isLoading && !current) {
    return (
      <div className="h-full overflow-y-auto px-3 pt-(--page-inset-top) pb-(--page-inset-bottom)">
        <div className="mx-auto flex w-full max-w-[900px] animate-pulse flex-col gap-4 pt-2">
          <div className="h-[164px] rounded-[16px] bg-bg-glass" />
          <div className="h-[104px] rounded-[16px] bg-bg-glass" />
        </div>
      </div>
    );
  }

  if (!seed) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 px-6 pb-(--page-inset-bottom) text-center">
        <span className="flex h-14 w-14 items-center justify-center rounded-full bg-fill-strong text-text-secondary">
          <WaveLine size={24} />
        </span>
        <h1 className="text-title font-[600] text-text-primary">
          {t(localOnly ? "wave.local_title" : "wave.empty_title")}
        </h1>
        <p className="max-w-[420px] text-body text-text-secondary">
          {t(localOnly ? "wave.local_body" : "wave.empty_body")}
        </p>
        <div className="mt-2 flex items-center gap-2">
          <Button variant="secondary" onClick={() => navigate("/")}>
            {t("wave.browse")}
          </Button>
          <Button variant="ghost" onClick={() => navigate("/library")}>
            {t("wave.library")}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="h-full overflow-y-auto px-3 pt-(--page-inset-top) pb-(--page-inset-bottom)">
      <div className="mx-auto flex w-full max-w-[900px] flex-col gap-[16px] pt-[6px]">
        <section className="flex items-center gap-4 rounded-[16px] bg-bg-glass p-4">
          <div className="relative h-[132px] w-[132px] shrink-0 overflow-hidden rounded-[10px] bg-bg-elevated">
            {seed.coverUrl ? (
              <CoverImage
                src={seed.coverUrl}
                alt={seed.title}
                fill
                sizes="132px"
                priority
                className="object-cover"
              />
            ) : null}
          </div>
          <div className="min-w-0 flex-1">
            <span className="text-[10px] font-[600] tracking-[0.09em] text-text-tertiary uppercase">
              {t("wave.eyebrow")}
            </span>
            <h1 className="mt-1 truncate text-[26px] leading-[1.12] font-[600] text-text-primary">
              {seed.title}
            </h1>
            <p className="mt-1 truncate text-body text-text-secondary">
              {seed.artists}
            </p>
            <p className="mt-2 text-caption text-text-tertiary">
              {t(seedLabel)}
            </p>
          </div>
        </section>

        {phase === "starting" ? (
          <section
            role="status"
            aria-live="polite"
            className="flex items-center gap-3 rounded-[16px] bg-bg-glass px-4 py-5"
          >
            <span className="h-5 w-5 shrink-0 animate-spin rounded-full border-2 border-text-primary/20 border-t-text-primary" />
            <div>
              <p className="text-label font-[500] text-text-primary">
                {t("wave.starting")}
              </p>
              <p className="mt-0.5 text-caption text-text-tertiary">
                {t("wave.starting_body")}
              </p>
            </div>
          </section>
        ) : phase === "error" ? (
          <section role="alert" className="rounded-[16px] bg-bg-glass p-4">
            <p className="text-label font-[500] text-text-primary">
              {t("wave.error_title")}
            </p>
            <p className="mt-1 text-caption text-text-tertiary">
              {t(active ? "wave.error_playing" : "wave.error_body")}
            </p>
            {errorText ? (
              <details className="mt-2">
                <summary className="cursor-pointer text-[11px] text-text-tertiary">
                  {t("wave.error_details")}
                </summary>
                <p className="mt-1 font-mono text-[11px] break-all text-text-tertiary opacity-70">
                  {errorText}
                </p>
              </details>
            ) : null}
            <Button
              variant="secondary"
              className="mt-3"
              onClick={() => void start()}
            >
              {t("wave.retry")}
            </Button>
          </section>
        ) : active ? (
          <section className="rounded-[16px] bg-bg-glass p-4">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-label font-[500] text-text-primary">
                  {t(readyLabel)}
                </p>
                <p className="mt-1 text-caption text-text-tertiary">
                  {t(queued === 1 ? "wave.ready_body_one" : "wave.ready_body", {
                    count: queued,
                  })}
                </p>
              </div>
              <Button variant="secondary" onClick={() => navigate("/player")}>
                <span className="flex items-center gap-[7px]">
                  <PlayFill size={14} />
                  {t("wave.open_player")}
                </span>
              </Button>
            </div>

            {upNext.length > 0 ? (
              <div className="mt-4">
                <p className="mb-1 px-1 text-[10px] font-[600] tracking-[0.09em] text-text-tertiary uppercase">
                  {t("wave.queue")}
                </p>
                {upNext.map((track) => (
                  <div
                    key={track.id}
                    className="flex items-center gap-3 rounded-[10px] px-1 py-1.5"
                  >
                    <span className="relative h-9 w-9 shrink-0 overflow-hidden rounded-[6px] bg-bg-elevated">
                      {track.coverUrl ? (
                        <CoverImage
                          src={track.coverUrl}
                          alt={track.title}
                          width={36}
                          height={36}
                          className="h-9 w-9 object-cover"
                        />
                      ) : null}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-label text-text-primary">
                        {track.title}
                      </span>
                      <span className="block truncate text-caption text-text-tertiary">
                        {track.artists}
                      </span>
                    </span>
                  </div>
                ))}
              </div>
            ) : null}

            <Button
              variant="ghost"
              className="mt-3"
              onClick={() => void start()}
            >
              {t("wave.restart")}
            </Button>
          </section>
        ) : (
          <section className="rounded-[16px] bg-bg-glass p-4">
            <p className="text-label font-[500] text-text-primary">
              {t("wave.idle_title")}
            </p>
            <p className="mt-1 max-w-[560px] text-caption text-text-tertiary">
              {t("wave.description")}
            </p>
            <Button
              variant="brand"
              className="mt-3"
              onClick={() => void start()}
            >
              <span className="flex items-center gap-[7px]">
                <WaveLine size={15} />
                {t("wave.start")}
              </span>
            </Button>
          </section>
        )}
      </div>
    </div>
  );
}
