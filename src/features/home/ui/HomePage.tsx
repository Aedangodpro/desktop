import { useState, useEffect } from "react";
import PopularTracksSection from "./PopularTracksSection";
import { HomeHero } from "./HomeHero";
import HomePageSkeleton from "./HomePageSkeleton";
import ListeningNowSection from "./ListeningNowSection";
import MyWaveSection from "./MyWaveSection";
import { useClientHome } from "../hooks/useClientHome";
import { useRecentlyPlayed } from "../hooks/useRecentlyPlayed";
import { useTranslation } from "@/languages";
import Button from "@/shared/ui/Button";
import { usePageBackdrop } from "@/shared/lib";
import { FireFill, AlbumFill, TimeFill, WaveFill } from "@mingcute/react";

export default function HomePage() {
  const [attempt, setAttempt] = useState(0);
  return (
    <HomeFeed
      key={attempt}
      attempt={attempt}
      onRetry={() => setAttempt((n) => n + 1)}
    />
  );
}

function HomeFeed({
  attempt,
  onRetry,
}: {
  attempt: number;
  onRetry: () => void;
}) {
  const { t } = useTranslation();
  const { data: catalog, isLoading: catalogLoading } = useClientHome(attempt);
  const { data: recentlyPlayed, isLoading: recentLoading } =
    useRecentlyPlayed(20);

  const topTracks = catalog.topTracks;
  const topAlbums = catalog.topAlbums;
  const playlists = catalog.playlists;
  const recent = recentlyPlayed ?? [];

  const isDataLoading = catalogLoading || recentLoading;
  const hasAnyData =
    topTracks.length > 0 ||
    topAlbums.length > 0 ||
    playlists.length > 0 ||
    recent.length > 0;
  const nothingLoaded = !isDataLoading && !hasAnyData;

  usePageBackdrop(
    topAlbums[0]?.item.coverUrl || topTracks[0]?.coverUrl || undefined,
  );

  const [skeletonExited, setSkeletonExited] = useState(() => !isDataLoading);

  useEffect(() => {
    if ((!isDataLoading || hasAnyData) && !skeletonExited) {
      const timer = setTimeout(() => {
        setSkeletonExited(true);
      }, 400);
      return () => clearTimeout(timer);
    }
  }, [isDataLoading, hasAnyData, skeletonExited]);

  const heroFallback =
    topAlbums[0] ??
    (topTracks[0]
      ? { type: "track" as const, item: topTracks[0], playCount: 0 }
      : null);

  return (
    <div className="relative h-full w-full overflow-y-auto overflow-x-hidden bg-transparent pt-(--page-inset-top) pb-(--page-inset-bottom)">
      <div className="relative z-1 grid grid-cols-1 items-start w-full">
        {nothingLoaded && (
          <div className="col-start-1 row-start-1 flex min-h-[60vh] w-full flex-col items-center justify-center gap-[6px] px-[24px] text-center">
            <span className="text-title font-[600] text-text-primary">
              {t("home.load_failed")}
            </span>
            <span className="text-body text-text-secondary">
              {t("playlist.load_failed_desc")}
            </span>
            <Button
              variant="secondary"
              onClick={onRetry}
              className="mt-[10px] !h-[36px] !rounded-[10px] !border-0 px-[16px]"
            >
              {t("offline.try_again")}
            </Button>
          </div>
        )}

        {hasAnyData && (
          <div className="col-start-1 row-start-1 w-full pb-[16px]">
            <HomeHero fallback={heroFallback} />

            <MyWaveSection fallbackSeed={topTracks[0] ?? null} />

            {topTracks.length > 0 && (
              <ListeningNowSection
                title={t("home.whatEveryonesOn")}
                icon={<FireFill />}
                tracks={topTracks.slice(0, 10)}
                headingMarginTop="mt-[26px]"
              />
            )}

            {recent.length > 0 && (
              <PopularTracksSection
                title={t("home.jumpBackIn")}
                icon={<TimeFill />}
                items={recent}
                headingMarginTop="mt-[26px]"
              />
            )}

            {topAlbums.length > 0 && (
              <PopularTracksSection
                title={t("home.popularAlbums")}
                icon={<AlbumFill />}
                items={topAlbums}
                headingMarginTop="mt-[26px]"
              />
            )}

            {playlists.length > 0 && (
              <PopularTracksSection
                title={t(
                  catalog.playlistSource === "home"
                    ? "home.dailyMixes"
                    : "home.popularPlaylists",
                )}
                subtitle={
                  catalog.playlistSource === "home"
                    ? t("home.dailyMixesSubtitle")
                    : undefined
                }
                icon={<WaveFill />}
                items={playlists}
                headingMarginTop="mt-[26px]"
              />
            )}
          </div>
        )}

        {!skeletonExited && (
          <div
            className={`col-start-1 row-start-1 w-full z-10 transition-opacity duration-300 ease-out ${
              !isDataLoading
                ? "opacity-0 pointer-events-none"
                : "opacity-100 pointer-events-auto"
            }`}
            onTransitionEnd={(event) => {
              if (event.target === event.currentTarget) setSkeletonExited(true);
            }}
          >
            <HomePageSkeleton />
          </div>
        )}
      </div>
    </div>
  );
}
