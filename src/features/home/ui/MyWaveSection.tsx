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
import { WaveRing } from "@/shared/effects/WaveRing";
import type { Track } from "@/shared/types";
import styles from "./MyWaveSection.module.css";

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
      className="relative mx-3 mt-[22px] overflow-hidden rounded-[16px] bg-bg-glass"
    >
      {/* The reference's haze is card-wide, not an oval behind the orb; this
          layer carries the olive ground to the card edges in dark chrome. */}
      <div aria-hidden="true" className={styles.haze} />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(88%_128%_at_88%_42%,rgba(220,244,202,0.16),rgba(220,244,202,0.03)_42%,transparent_68%)]"
      />
      <div className="relative flex flex-col gap-4 p-4 min-[700px]:flex-row min-[700px]:items-center min-[700px]:gap-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:gap-5 min-[700px]:contents">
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

          {/* The copy reserve tracks the orb's width at each tablet/desktop step,
            so the ring sits beside the text instead of under it from 700px up. */}
          <div className="relative z-10 flex min-w-0 flex-1 flex-col justify-center min-[700px]:pr-[242px] md:pr-[282px] lg:min-h-[280px] lg:pr-[406px] xl:min-h-[280px] xl:pr-[412px]">
            <div className="relative z-10">
              <span className="text-[10px] font-[600] tracking-[0.09em] text-text-tertiary uppercase">
                {t("wave.eyebrow")}
              </span>
              <h2 className="mt-1 truncate text-[22px] leading-[1.12] font-[600] text-text-primary">
                {seed?.title ?? t("wave.empty_title")}
              </h2>
              <p className="mt-1 line-clamp-2 text-body text-text-secondary">
                {seed?.artists ?? t("wave.empty_body")}
              </p>
              <p className="mt-2 line-clamp-2 text-caption text-text-tertiary min-[700px]:line-clamp-none">
                {active
                  ? `${t(readyLabel)} · ${
                      queued === 1
                        ? t("wave.ready_body_one", { count: queued })
                        : t("wave.ready_body", { count: queued })
                    }`
                  : t("wave.description")}
              </p>

              <div className="mt-3 flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center">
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
                    variant="brand"
                    className="!h-[36px] !rounded-full px-4"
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
          </div>
        </div>

        {/* Reference mark: 2:1, 336x168 at lg/xl, 224x112 at md and
            200x100 from 700px (the 744px iPad mini). From 700px up it sits
            beside the copy; 640-699 keeps the cover and copy in a row with
            the mark centred below; phones use 160x80. */}
        <div className="relative mx-auto mt-4 aspect-[2] w-full max-w-[160px] sm:max-w-[200px] min-[700px]:absolute min-[700px]:top-1/2 min-[700px]:right-[24px] min-[700px]:mt-0 min-[700px]:h-[100px] min-[700px]:w-[200px] min-[700px]:max-w-none min-[700px]:-translate-y-1/2 md:right-[40px] md:h-[112px] md:w-[224px] md:max-w-none lg:h-[168px] lg:w-[336px] lg:right-[46px] xl:h-[168px] xl:w-[336px] xl:right-[52px]">
          <WaveRing className="h-full w-full" />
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
