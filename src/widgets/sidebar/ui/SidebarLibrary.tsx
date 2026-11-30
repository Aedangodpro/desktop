import { Link } from "react-router-dom";
import { AddLine, HeartFill } from "@mingcute/react";
import { useTranslation } from "@/languages";
import { usePlaylistsList } from "@/features/library/hooks";
import { useModalStore } from "@/features/library";
import { CoverImage } from "@/features/covers";
import { useStableNavigate } from "@/shared/hooks/useStableNavigate";
import { cn } from "@/shared/lib";

/** Expanded-mode library context: saved music and the recent playlists. */
export function SidebarLibrary() {
  const { t } = useTranslation();
  const navigate = useStableNavigate();
  const openCreatePlaylist = useModalStore((state) => state.openCreatePlaylist);
  const { data } = usePlaylistsList();
  const recent = data.playlists.slice(0, 6);

  const rowClass =
    "group flex h-9 w-full cursor-pointer items-center gap-2.5 rounded-control px-2.5 text-left transition-colors duration-150 hover:bg-black/[0.04] dark:hover:bg-white/[0.05]";

  return (
    <div className="mt-4 flex min-h-0 flex-col">
      <div className="flex items-center justify-between px-2.5 pb-1">
        <span className="text-[10px] font-[600] tracking-[0.09em] text-text-tertiary uppercase">
          {t("common.sidebar.your_library")}
        </span>
        <button
          type="button"
          aria-label={t("common.sidebar.new_playlist")}
          title={t("common.sidebar.new_playlist")}
          onClick={() => openCreatePlaylist()}
          className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-[6px] border-none bg-transparent text-text-tertiary transition-colors hover:bg-black/[0.06] hover:text-text-primary dark:hover:bg-white/[0.08]"
        >
          <AddLine size={15} />
        </button>
      </div>

      <Link to="/library/saved" className={rowClass}>
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[5px] bg-fill-strong text-text-secondary">
          <HeartFill size={14} />
        </span>
        <span className="truncate text-label text-text-secondary group-hover:text-text-primary">
          {t("common.sidebar.liked_songs")}
        </span>
      </Link>

      {recent.map((playlist) => (
        <button
          key={playlist.id}
          type="button"
          // A user playlist is owned by the library route, not the catalog
          // collection route; the latter would fetch a catalog playlist with
          // the same id (and usually 404).
          onClick={() =>
            navigate(`/library/playlist?id=${encodeURIComponent(playlist.id)}`)
          }
          className={cn(rowClass, "border-0 bg-transparent")}
        >
          <span className="h-6 w-6 shrink-0 overflow-hidden rounded-[5px] bg-bg-elevated">
            {playlist.coverUrl ? (
              <CoverImage
                src={playlist.coverUrl}
                alt=""
                width={24}
                height={24}
                className="h-6 w-6 object-cover"
              />
            ) : null}
          </span>
          <span className="truncate text-label text-text-secondary group-hover:text-text-primary">
            {playlist.title}
          </span>
        </button>
      ))}
    </div>
  );
}
