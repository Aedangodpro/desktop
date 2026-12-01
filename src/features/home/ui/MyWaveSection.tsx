import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { PlayFill, WaveLine } from "@mingcute/react";
import Button from "@/shared/ui/Button";
import { CoverImage } from "@/features/covers";
import { useLikedTracks } from "@/features/library/hooks/useLikedTracks";
import { isLocalTrackId } from "@/shared/media/local";
import { playerEngine } from "@/features/player/engine/playerEngine";
import { radioSeedId } from "@/features/player/engine/radioMode";
import { usePlayerStore } from "@/features/player/store/playerStore";
import { useTranslation } from "@/languages";
import type { Track } from "@/shared/types";

type Phase = "idle" | "starting" | "error";

/**
 * The home entry point for My Wave. The rail no longer carries a separate
 * page: the card seeds from what is playing, then the listener's catalog
 * likes, then the first chart track, and starts the same radio station.
 */
export default function MyWaveSection({
  fallbackSeed,
}: {
  fallbackSeed: Track | null;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const current = usePlayerStore((state) => state.currentTrack);
  const queue = usePlayerStore((state) => state.queue);
  const currentIndex = usePlayerStore((state) => state.currentIndex);
  const playbackContext = usePlayerStore((state) => state.playbackContext);
  const playbackStatus = usePlayerStore((state) => state.status);
  const { data: liked } = useLikedTracks();
  const [phase, setPhase] = useState<Phase>("idle");
  const [errorText, setErrorText] = useState<string | null>(null);

  const remoteLiked = useMemo(
    () =>
      liked.tracks.filter(
        (track) => !isLocalTrackId(track.id) && track.title.trim().length > 0,
      ),
    [liked.tracks],
  );
  const stationSeedId = radioSeedId(playbackContext);
  const stationSeed = useMemo<Track | null>(() => {
    if (!stationSeedId) return null;
    return queue.find((track) => track.id === stationSeedId) ?? null;
  }, [queue, stationSeedId]);
  const seed = useMemo<Track | null>(() => {
    if (stationSeed) return stationSeed;
    if (current && !isLocalTrackId(current.id)) return current;
    // A chart track is only a fallback: a signed-in listener's own like is a
    // better seed than the current global chart.
    return remoteLiked[0] ?? fallbackSeed ?? null;
  }, [stationSeed, current, remoteLiked, fallbackSeed]);

  const active = Boolean(stationSeed);
  const queued = Math.max(0, queue.length - Math.max(0, currentIndex + 1));
  const readyLabel =
    playbackStatus === "playing"
      ? "wave.ready"
      : playbackStatus === "loading"
        ? "wave.ready_starting"
        : "wave.ready_paused";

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

  return (
    <section
      aria-label={t("wave.eyebrow")}
      className="mx-3 mt-[22px] overflow-hidden rounded-[16px] bg-bg-glass"
    >
      <div className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center">
        <div className="relative h-[88px] w-[88px] shrink-0 overflow-hidden rounded-[10px] bg-bg-elevated sm:h-[118px] sm:w-[118px]">
          {seed?.coverUrl ? (
            <CoverImage
              src={seed.coverUrl}
              alt={seed.title}
              fill
              sizes="(min-width: 640px) 118px, 88px"
              priority
              className="object-cover"
            />
          ) : (
            <span className="flex h-full w-full items-center justify-center text-text-tertiary">
              <WaveLine size={28} />
            </span>
          )}
        </div>

        <div className="min-w-0 flex-1">
          <span className="text-[10px] font-[600] tracking-[0.09em] text-text-tertiary uppercase">
            {t("wave.eyebrow")}
          </span>
          <h2 className="mt-1 truncate text-[22px] leading-[1.12] font-[600] text-text-primary">
            {seed?.title ?? t("wave.empty_title")}
          </h2>
          <p className="mt-1 line-clamp-2 text-body text-text-secondary">
            {seed?.artists ?? t("wave.empty_body")}
          </p>
          <p className="mt-2 line-clamp-2 text-caption text-text-tertiary sm:line-clamp-none">
            {active
              ? `${t(readyLabel)} · ${
                  queued === 1
                    ? t("wave.ready_body_one", { count: queued })
                    : t("wave.ready_body", { count: queued })
                }`
              : t("wave.description")}
          </p>
        </div>

        <div className="flex w-full shrink-0 flex-col gap-2 sm:w-auto sm:items-end">
          {phase === "starting" ? (
            <span
              role="status"
              aria-live="polite"
              className="flex h-[36px] items-center justify-center gap-2 rounded-full bg-fill-strong px-4 text-label text-text-primary"
            >
              <span className="h-4 w-4 animate-spin rounded-full border-2 border-text-primary/20 border-t-text-primary" />
              {t("wave.starting")}
            </span>
          ) : active ? (
            <Button
              variant="secondary"
              className="!h-[36px] !rounded-full !border-0 px-4"
              onClick={() => navigate("/player")}
            >
              <span className="flex items-center gap-[7px]">
                <PlayFill size={14} />
                {t("wave.open_player")}
              </span>
            </Button>
          ) : (
            <Button
              variant="primary"
              className="!h-[36px] !rounded-full !border-0 px-4"
              disabled={!seed}
              onClick={() => void start()}
            >
              <span className="flex items-center gap-[7px]">
                <WaveLine size={15} />
                {t("wave.start")}
              </span>
            </Button>
          )}
        </div>
      </div>

      {phase === "error" ? (
        <div role="alert" className="border-t border-border-alpha-14 px-4 py-3">
          <p className="text-label text-text-primary">
            {t("wave.error_title")}
          </p>
          <p className="mt-0.5 text-caption text-text-tertiary">
            {t(active ? "wave.error_playing" : "wave.error_body")}
          </p>
          {errorText ? (
            <p className="mt-1 font-mono text-[11px] break-all text-text-tertiary opacity-70">
              {errorText}
            </p>
          ) : null}
          <Button
            variant="secondary"
            className="mt-2 !h-[32px] !rounded-full !border-0 px-3"
            onClick={() => void start()}
          >
            {t("wave.retry")}
          </Button>
        </div>
      ) : null}
    </section>
  );
}
