import { useState, useEffect } from "react";
import PopularTracksSection from "./PopularTracksSection";
import { HomeHero } from "./HomeHero";
import DailyMixesSection from "./DailyMixesSection";
import HomePageSkeleton, { MixesSectionSkeleton } from "./HomePageSkeleton";
import { usePopularTracksAllTime } from "../hooks/usePopularTracks";
import { useListeningNow } from "../hooks/useListeningNow";
import ListeningNowSection from "./ListeningNowSection";
import { useRecentlyPlayed } from "../hooks/useRecentlyPlayed";
import { useDailyMixes } from "../hooks/useDailyMixes";
import { useMostSaved, usePopularAlbums } from "../hooks/useExploreCollections";
import { useTranslation } from "@/languages";
import Button from "@/shared/ui/Button";
import { usePageBackdrop } from "@/shared/lib";
import { useHomeBackdrop } from "../hooks/useHomeBackdrop";
import {
  AlbumFill,
  BookmarkFill,
  FireFill,
  TrophyFill,
  TimeFill,
} from "@mingcute/react";

export default function HomePage() {
  const [attempt, setAttempt] = useState(0);
  return <HomeFeed key={attempt} onRetry={() => setAttempt((n) => n + 1)} />;
}

function HomeFeed({ onRetry }: { onRetry: () => void }) {
  const { t } = useTranslation();

  const { tracks: listeningNow, isLoading: tracksLoading } = useListeningNow();
  const { data: popularTracksAllTime, isLoading: allTimeLoading } =
    usePopularTracksAllTime(20);
  const { data: recentlyPlayed, isLoading: recentLoading } =
    useRecentlyPlayed(20);
  const { items: popularAlbums, isLoading: albumsLoading } = usePopularAlbums();
  const { items: mostSaved, isLoading: savedLoading } = useMostSaved();
  const { data: dailyMixes, isLoading: mixesLoading } = useDailyMixes();
  const hasMixes = dailyMixes.length > 0;
  const firstAlbum = popularAlbums[0];
  const firstAlbumCover =
    firstAlbum?.type === "album" ? firstAlbum.item.coverUrl : undefined;
  const homeBackdrop = useHomeBackdrop(dailyMixes);
  const usesMixBackdrop = hasMixes || mixesLoading;
  usePageBackdrop(
    usesMixBackdrop
      ? homeBackdrop.backdrop
      : firstAlbumCover || listeningNow[0]?.coverUrl || undefined,
    usesMixBackdrop ? { blur: 56, dim: 0.22 } : undefined,
  );

  const hasMixesSlot = hasMixes || mixesLoading;
  const isDataLoading =
    tracksLoading ||
    allTimeLoading ||
    recentLoading ||
    albumsLoading ||
    savedLoading;

  const isReady = !isDataLoading;
  const hasAnyData =
    hasMixes ||
    popularAlbums.length > 0 ||
    listeningNow.length > 0 ||
    (recentlyPlayed?.length ?? 0) > 0 ||
    (popularTracksAllTime?.length ?? 0) > 0 ||
    mostSaved.length > 0;
  const nothingLoaded =
    !mixesLoading &&
    !hasMixes &&
    popularAlbums.length === 0 &&
    listeningNow.length === 0 &&
    !recentlyPlayed?.length &&
    !popularTracksAllTime?.length &&
    mostSaved.length === 0;
  const [skeletonExited, setSkeletonExited] = useState(() => !isDataLoading);
  // The secondary rows stay one click away instead of filling the first
  // screen with six equal-weight sections.
  const [moreOpen, setMoreOpen] = useState(false);

  useEffect(() => {
    if ((isReady || hasAnyData) && !skeletonExited) {
      const timer = setTimeout(() => {
        setSkeletonExited(true);
      }, 400);
      return () => clearTimeout(timer);
    }
  }, [isReady, hasAnyData, skeletonExited]);

  return (
    <div className="relative h-full w-full overflow-y-auto overflow-x-hidden bg-transparent pt-(--page-inset-top) pb-(--page-inset-bottom)">
      <div className="relative z-1 grid grid-cols-1 items-start w-full">
        {isReady && nothingLoaded && (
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
            <HomeHero fallback={popularAlbums[0] ?? null} />

            {mixesLoading ? (
              <MixesSectionSkeleton />
            ) : (
              hasMixes && (
                <div style={{ animation: "page-enter 200ms ease-out" }}>
                  <DailyMixesSection
                    mixes={dailyMixes}
                    headingMarginTop="mt-[22px]"
                    accentCoverUrl={homeBackdrop.cover}
                  />
                </div>
              )
            )}

            {/* Same order as the home reference: what you would press first,
                then the lists you scroll. */}
            {listeningNow.length > 0 && (
              <ListeningNowSection
                title={t("home.whatEveryonesOn")}
                icon={<FireFill />}
                tracks={listeningNow}
                headingMarginTop={hasMixesSlot ? "mt-[26px]" : "mt-0"}
              />
            )}

            {recentlyPlayed && recentlyPlayed.length > 0 && (
              <PopularTracksSection
                title={t("home.jumpBackIn")}
                icon={<TimeFill />}
                items={recentlyPlayed}
                headingMarginTop="mt-[26px]"
              />
            )}

            {moreOpen && (
              <>
                {popularTracksAllTime && popularTracksAllTime.length > 0 && (
                  <PopularTracksSection
                    title={t("home.mostListened")}
                    icon={<TrophyFill />}
                    items={popularTracksAllTime}
                    headingMarginTop="mt-[26px]"
                  />
                )}

                {popularAlbums.length > 0 && (
                  <PopularTracksSection
                    title={t("home.popularAlbums")}
                    icon={<AlbumFill />}
                    items={popularAlbums}
                    headingMarginTop="mt-[26px]"
                  />
                )}

                {mostSaved.length > 0 && (
                  <PopularTracksSection
                    title={t("home.mostSaved")}
                    icon={<BookmarkFill />}
                    items={mostSaved}
                    headingMarginTop="mt-[26px]"
                  />
                )}
              </>
            )}

            {(popularTracksAllTime?.length ?? 0) > 0 ||
            popularAlbums.length > 0 ||
            mostSaved.length > 0 ? (
              <div className="px-3 pt-[18px]">
                <Button
                  variant="secondary"
                  onClick={() => setMoreOpen((open) => !open)}
                  className="!h-[32px] !rounded-full !border-0 px-[14px]"
                >
                  {moreOpen ? t("home.showLess") : t("home.more")}
                </Button>
              </div>
            ) : null}
          </div>
        )}

        {!skeletonExited && (
          <div
            className={`col-start-1 row-start-1 w-full z-10 transition-opacity duration-300 ease-out ${
              isReady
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
