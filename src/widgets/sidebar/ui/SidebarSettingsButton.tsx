import { sidebarNavItems } from "@/features/navigation/data/navigation";
import { useTranslation } from "@/languages";
import { useModalStore } from "@/features/library";
import { Tooltip } from "@/shared/ui";
import { cn } from "@/shared/lib";

export function SidebarSettingsButton({
  expanded = false,
}: {
  expanded?: boolean;
}) {
  const { t } = useTranslation();
  const settingsOpen = useModalStore((state) => state.settingsOpen);
  const toggleSettings = useModalStore((state) => state.toggleSettings);

  const settingsItem = sidebarNavItems.find((item) => item.id === "settings");
  if (!settingsItem) return null;

  const Icon = settingsItem.Icon;
  const tooltipLabel = t("common.sidebar.settings") || settingsItem.label;

  const button = (
    <button
      type="button"
      aria-pressed={settingsOpen}
      aria-label={tooltipLabel}
      onClick={toggleSettings}
      className={cn(
        "group relative flex cursor-pointer items-center rounded-control border-0 bg-transparent transition-colors duration-150 active:scale-[0.98]",
        expanded
          ? "h-9 w-full gap-3 px-2.5 hover:bg-black/[0.04] dark:hover:bg-white/[0.05]"
          : "h-9 w-9 justify-center",
      )}
    >
      <Icon
        size={expanded ? 20 : 24}
        className={cn(
          "relative z-10 shrink-0 text-text-primary transition-opacity duration-150 ease-out",
          settingsOpen ? "opacity-100" : "opacity-55 group-hover:opacity-90",
        )}
      />
      {expanded ? (
        <span className="truncate text-label font-[500] text-text-primary">
          {tooltipLabel}
        </span>
      ) : null}
    </button>
  );

  if (expanded) return button;
  return (
    <Tooltip content={tooltipLabel} side="right" sideOffset={12}>
      {button}
    </Tooltip>
  );
}
