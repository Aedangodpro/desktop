import { PlayFill, PauseFill } from "@mingcute/react";
import { playerEngine, usePlayerStore } from "@/features/player";
import CoverImage from "@/features/covers/ui/CoverImage";
import Button from "@/shared/ui/Button";
import { collectionPath } from "@/features/collection/lib/collectionPreview";
import { useStableNavigate } from "@/shared/hooks/useStableNavigate";
import { useTranslation } from "@/languages";
import type { PopularItem } from "../hooks/usePopularTracks";

function fallbackMeta(item: PopularItem): {
  title: string;
  subtitle: string;
  coverUrl: string;
} {
  switch (item.type) {
    case "track":
      return {
        title: item.item.title,
        subtitle: item.item.artists,
        coverUrl: item.item.coverUrl,
      };
    case "album":
      return {
        title: item.item.title,
        subtitle: item.item.artist,
        coverUrl: item.item.coverUrl,
      };
    case "playlist":
      return {
        title: item.item.title,
        subtitle: item.item.owner,
        coverUrl: item.item.coverUrl,
      };
  }
}

/**
 * One focal point for the first screen: the track that is already loaded, or
 * the first catalog album when the queue is empty. Everything else on home is
 * a row below it, so the page has a clear "press this" action instead of six
 * equal-weight sections.
 */
export function HomeHero({ fallback }: { fallback: PopularItem | null }) {
  const { t } = useTranslation();
  const navigate = useStableNavigate();
  const current = usePlayerStore((state) => state.currentTrack);
  const status = usePlayerStore((state) => state.status);

  if (!current && !fallback) return null;

  const meta = fallback ? fallbackMeta(fallback) : null;
  const title = current?.title ?? meta?.title ?? "";
  const subtitle = current?.artists ?? meta?.subtitle ?? "";
  const coverUrl = current?.coverUrl ?? meta?.coverUrl ?? "";
  const playing = Boolean(current) && status === "playing";
  const eyebrow = current ? t("home.continueListening") : t("home.startHere");
  const actionLabel = current
    ? playing
      ? t("home.pause")
      : t("home.resume")
    : t("home.play");

  const handleAction = () => {
    if (current) {
      void playerEngine.togglePlayPause();
      return;
    }
    if (!fallback) return;
    switch (fallback.type) {
      case "album":
        navigate(collectionPath("album", fallback.item.id));
        return;
      case "playlist":
        navigate(collectionPath("playlist", fallback.item.id));
        return;
      case "track":
        void playerEngine.playTrack(
          fallback.item,
          [fallback.item],
          `${fallback.item.title} Radio`,
          fallback.item.coverUrl,
        );
    }
  };

  return (
    <div className="flex items-end gap-3 px-3 pb-[4px] pt-1 sm:gap-[20px]">
      <div className="relative h-[96px] w-[96px] shrink-0 overflow-hidden rounded-[10px] bg-bg-elevated shadow-[0_18px_44px_-24px_rgba(0,0,0,0.55)] sm:h-[148px] sm:w-[148px]">
        {coverUrl ? (
          <CoverImage
            src={coverUrl}
            alt={title}
            fill
            sizes="(min-width: 640px) 148px, 96px"
            priority
            className="object-cover"
          />
        ) : null}
      </div>
      <div className="flex min-w-0 flex-1 flex-col items-start gap-[4px] pb-1 sm:gap-[6px]">
        <span className="text-[10px] font-[600] tracking-[0.09em] text-text-tertiary uppercase">
          {eyebrow}
        </span>
        <span className="max-w-full truncate text-[20px] leading-[1.1] font-[600] text-text-primary sm:text-[26px]">
          {title}
        </span>
        {subtitle ? (
          <span className="max-w-full truncate text-body text-text-secondary">
            {subtitle}
          </span>
        ) : null}
        <Button
          variant="secondary"
          onClick={handleAction}
          className="mt-[4px] !h-[32px] !rounded-full !border-0 px-[14px] sm:mt-[6px] sm:!h-[34px] sm:px-[16px]"
        >
          <span className="flex items-center gap-[7px]">
            {playing ? <PauseFill size={15} /> : <PlayFill size={15} />}
            {actionLabel}
          </span>
        </Button>
      </div>
    </div>
  );
}
