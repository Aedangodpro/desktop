import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { sidebarNavItems } from "@/features/navigation/data/navigation";
import { useTranslation } from "@/languages";
import { Tooltip } from "@/shared/ui";
import { cn } from "@/shared/lib";
import { useOfflineModeStore } from "@/features/connectivity";

export interface SidebarNavItemsProps {
  searchOpen: boolean;
  onSearchToggle: () => void;
  expanded?: boolean;
}

export function SidebarNavItems({
  searchOpen,
  onSearchToggle,
  expanded = false,
}: SidebarNavItemsProps) {
  const { pathname } = useLocation();
  const { t } = useTranslation();
  const [pendingHref, setPendingHref] = useState<string | null>(null);
  const offline = useOfflineModeStore((state) => state.offline);

  useEffect(() => {
    setPendingHref(null);
  }, [pathname]);

  const isRouteActive = (href: string) => {
    if (pendingHref) return href === pendingHref;
    if (href === "/") {
      return pathname === "/" || pathname === "/home";
    }
    return pathname === href || pathname?.startsWith(`${href}/`);
  };

  const isItemActive = (id: string, href?: string) => {
    if (id === "search") {
      return searchOpen;
    }
    return href ? isRouteActive(href) : false;
  };

  const rowClass = cn(
    "group relative flex cursor-pointer items-center rounded-control transition-colors duration-150",
    expanded
      ? "h-9 w-full gap-3 px-2.5"
      : "h-9 w-9 justify-center active:scale-[0.96]",
  );
  const activeRow = "bg-black/[0.05] dark:bg-white/[0.07]";
  const idleRow = "hover:bg-black/[0.04] dark:hover:bg-white/[0.05]";

  return (
    <>
      {sidebarNavItems
        .filter((item) => item.id !== "settings")
        .filter((item) => !offline || item.id === "library")
        .map((item) => {
          const active = isItemActive(item.id, item.href);
          const Icon = item.Icon;
          const label = t(`common.sidebar.${item.id}`) || item.label;
          const content = (
            <>
              {expanded && active ? (
                <span
                  aria-hidden
                  className="absolute top-1/2 left-0 h-4 w-[2px] -translate-y-1/2 rounded-full bg-accent-primary"
                />
              ) : null}
              <Icon
                size={expanded ? 20 : 24}
                className={cn(
                  "relative z-10 shrink-0 text-text-primary",
                  active
                    ? "opacity-100"
                    : "opacity-55 transition-opacity duration-150 ease-out group-hover:opacity-90",
                )}
              />
              {expanded ? (
                <span className="truncate text-label font-[500] text-text-primary">
                  {label}
                </span>
              ) : null}
            </>
          );
          const className = cn(rowClass, active ? activeRow : idleRow);

          if (item.id === "search") {
            const button = (
              <button
                type="button"
                aria-pressed={searchOpen}
                aria-label={label}
                onClick={onSearchToggle}
                className={cn(className, "border-0 bg-transparent p-0")}
              >
                {content}
              </button>
            );
            return expanded ? (
              <div key={item.id}>{button}</div>
            ) : (
              <Tooltip
                key={item.id}
                content={label}
                side="right"
                sideOffset={12}
              >
                {button}
              </Tooltip>
            );
          }

          const link = (
            <Link
              to={item.href!}
              aria-label={label}
              aria-current={active ? "page" : undefined}
              onPointerDown={(event) => {
                if (event.button === 0) setPendingHref(item.href!);
              }}
              onPointerLeave={(event) => {
                if (event.buttons & 1) setPendingHref(null);
              }}
              onPointerCancel={() => setPendingHref(null)}
              className={className}
            >
              {content}
            </Link>
          );
          return expanded ? (
            <div key={item.id}>{link}</div>
          ) : (
            <Tooltip key={item.id} content={label} side="right" sideOffset={12}>
              {link}
            </Tooltip>
          );
        })}
    </>
  );
}
