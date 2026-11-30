import { memo } from "react";
import { LayoutLeftLine } from "@mingcute/react";
import { SidebarNavItems } from "./SidebarNavItems";
import { SidebarSettingsButton } from "./SidebarSettingsButton";
import { SidebarLibrary } from "./SidebarLibrary";
import { useSidebarExpanded, useSidebarStore } from "../store/sidebarStore";
import { useTranslation } from "@/languages";
import { cn } from "@/shared/lib";

export interface SidebarProps {
  searchOpen: boolean;
  onSearchToggle: () => void;
}

/**
 * Two shapes, one navigation model: an expanded library (labels plus recent
 * playlists) on a wide window, and the original icon rail below the breakpoint
 * or when the listener pins it shut. The rail's tooltips and keyboard path are
 * unchanged.
 */
function Sidebar({ searchOpen, onSearchToggle }: SidebarProps) {
  const { t } = useTranslation();
  const expanded = useSidebarExpanded();
  const setExpanded = useSidebarStore((state) => state.setExpanded);

  return (
    <div
      className={cn(
        // A static translucent fill instead of the old full-height
        // backdrop-blur: the blur re-composited the page behind the rail on
        // every scroll, and the glass fill reads the same at this width.
        "flex h-full flex-col overflow-hidden rounded-item border-none bg-bg-glass",
        expanded ? "w-[228px]" : "w-[58px]",
      )}
    >
      <div
        className={cn(
          "flex h-[44px] shrink-0 items-center",
          expanded ? "justify-between pl-[14px] pr-[8px]" : "justify-center",
        )}
      >
        {expanded ? (
          <span className="font-roboto-flex-heading text-[15px] font-[600] tracking-tight text-text-primary">
            Liner
          </span>
        ) : null}
        <button
          type="button"
          aria-expanded={expanded}
          aria-label={
            expanded ? t("common.sidebar.collapse") : t("common.sidebar.expand")
          }
          onClick={() => setExpanded(!expanded)}
          className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-control border-none bg-transparent text-text-tertiary transition-colors duration-150 hover:bg-black/[0.05] hover:text-text-primary active:scale-[0.96] dark:hover:bg-white/[0.08]"
        >
          <LayoutLeftLine
            size={18}
            className={cn(
              "transition-transform duration-200",
              expanded ? "" : "rotate-180",
            )}
          />
        </button>
      </div>

      <nav
        className={cn(
          "flex min-h-0 flex-1 flex-col overflow-y-auto overflow-x-hidden pb-2",
          expanded ? "gap-[2px] px-2" : "items-center gap-[20px] pt-[2px]",
        )}
      >
        <SidebarNavItems
          expanded={expanded}
          searchOpen={searchOpen}
          onSearchToggle={onSearchToggle}
        />
        {expanded ? <SidebarLibrary /> : null}
      </nav>

      <div
        className={cn(
          "flex shrink-0 flex-col pb-[16px] pt-[8px]",
          expanded ? "px-2" : "items-center",
        )}
      >
        <SidebarSettingsButton expanded={expanded} />
      </div>
    </div>
  );
}

export default memo(Sidebar);
