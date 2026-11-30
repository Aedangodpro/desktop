import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { ThemeProvider } from "next-themes";
import { I18nProvider } from "@/languages";
import { GlobalTooltip, RootErrorBoundary, ToastProvider } from "@/shared/ui";
import { usePlayerStore } from "@/features/player";
import { useVisualModeStore } from "@/features/player/store/visualModeStore";
import { useSidebarStore } from "@/widgets/sidebar/store/sidebarStore";
import {
  setLocalLibraryStorageKey,
  writeLocalLibrary,
} from "@/features/library/local-account/store/localLibrary";
import { PreviewShell } from "./PreviewShell";
import {
  previewLibrary,
  previewQueue,
  previewSeed,
  type PreviewCover,
} from "./demoData";
import "@/app/globals.css";

const params = new URLSearchParams(window.location.search);
const cover: PreviewCover =
  params.get("cover") === "bright" ? "bright" : "dark";
const theme = params.get("theme") === "dark" ? "dark" : "light";

// Keep preview state away from the keys the real app reads: the persisted
// stores are renamed, and the library store is pointed at its own key before
// it is seeded. The real library is never read or written by this frame.
usePlayerStore.persist.setOptions({ name: "liner_preview_player_session" });
useSidebarStore.persist.setOptions({ name: "liner_preview_sidebar" });
useVisualModeStore.persist.setOptions({ name: "liner_preview_visual_mode" });
localStorage.removeItem("liner_preview_player_session");
localStorage.removeItem("liner_preview_sidebar");
localStorage.removeItem("liner_preview_visual_mode");

const PREVIEW_LIBRARY_KEY = "liner_preview_library_v1";
setLocalLibraryStorageKey(PREVIEW_LIBRARY_KEY);
localStorage.removeItem(PREVIEW_LIBRARY_KEY);
writeLocalLibrary(previewLibrary());

useSidebarStore.setState({ expanded: null });
useVisualModeStore.setState({ albumTheme: true });

const seed = previewSeed(cover);
usePlayerStore.setState({
  status: "paused",
  queue: previewQueue(cover),
  currentIndex: 0,
  currentTrack: seed,
  positionMs: 78_000,
  durationMs: seed.durationMs,
  error: null,
  playbackContext: null,
  playbackContextCover: null,
  repeat: "off",
  shuffle: false,
});

const rootElement = document.getElementById("root");
if (!rootElement) throw new Error("preview root missing");

createRoot(rootElement).render(
  <StrictMode>
    <ThemeProvider
      attribute="data-theme"
      forcedTheme={theme}
      enableSystem={false}
      storageKey="liner_preview_theme"
    >
      <I18nProvider>
        <MemoryRouter initialEntries={["/"]}>
          <ToastProvider>
            <RootErrorBoundary>
              <GlobalTooltip />
              <PreviewShell cover={cover} />
            </RootErrorBoundary>
          </ToastProvider>
        </MemoryRouter>
      </I18nProvider>
    </ThemeProvider>
  </StrictMode>,
);
