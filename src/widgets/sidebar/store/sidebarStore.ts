import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import { useEffect, useState } from "react";

/**
 * Sidebar width preference.
 *
 * `null` means "follow the window": the library is expanded on a wide screen
 * and falls back to the icon rail below the breakpoint. Once the listener
 * presses the collapse control, that choice is pinned and persisted, because a
 * rail they asked for should not spring open again at the next resize.
 */
interface SidebarState {
  expanded: boolean | null;
  setExpanded: (expanded: boolean | null) => void;
}

/**
 * Below this the expanded library would leave the dock under its 1120 px
 * breakpoint: 228 px of sidebar plus the shell padding and gap means a 1280
 * window gives the dock ~1030 px, which hides its visualizer. 1380 keeps the
 * dock at ~1130 px, above the breakpoint.
 */
export const SIDEBAR_EXPANDED_MIN_WIDTH = 1380;

export const useSidebarStore = create<SidebarState>()(
  persist(
    (set) => ({
      expanded: null,
      setExpanded: (expanded) => set({ expanded }),
    }),
    {
      name: "liner_sidebar_expanded",
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({ expanded: state.expanded }),
    },
  ),
);

function wideEnough(): boolean {
  if (typeof window === "undefined") return true;
  return window.matchMedia(`(min-width: ${SIDEBAR_EXPANDED_MIN_WIDTH}px)`)
    .matches;
}

export function useSidebarExpanded(): boolean {
  const preference = useSidebarStore((state) => state.expanded);
  const [wide, setWide] = useState(wideEnough);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const query = window.matchMedia(
      `(min-width: ${SIDEBAR_EXPANDED_MIN_WIDTH}px)`,
    );
    const update = () => setWide(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  return preference ?? wide;
}
