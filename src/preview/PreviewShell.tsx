import { WaveFill } from "@mingcute/react";
import Header from "@/features/navigation/ui/Header";
import Sidebar from "@/widgets/sidebar";
import { HomeHero } from "@/features/home/ui/HomeHero";
import PopularTracksSection from "@/features/home/ui/PopularTracksSection";
import { MiniPlayer } from "@/features/player";
import { previewItems, type PreviewCover } from "./demoData";

/**
 * The real shell pieces in the real geometry: `Sidebar`, `HomeHero`, a catalog
 * row and the `MiniPlayer` dock, with the same insets `AppFrame` uses.
 *
 * It is deliberately non-interactive. The dock and hero are backed by the real
 * stores, and a stray click could start a network resolve or write to the
 * on-device library; the preview is for judging layout and album colour.
 */
export function PreviewShell({ cover }: { cover: PreviewCover }) {
  return (
    <div
      inert
      className="relative flex h-full w-full flex-col overflow-hidden rounded-item bg-bg-canvas p-1.5"
    >
      <div className="absolute inset-x-1.5 top-1.5 z-45">
        <Header />
      </div>

      <div className="relative z-10 flex min-h-0 flex-1 flex-row gap-1.5 overflow-hidden">
        <aside className="mt-[56px] flex shrink-0 flex-col">
          <Sidebar searchOpen={false} onSearchToggle={() => undefined} />
        </aside>

        <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-1.5 overflow-hidden">
          <main className="relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-item">
            <div className="h-full overflow-y-auto pt-[56px] pb-[16px]">
              <HomeHero fallback={null} />
              <PopularTracksSection
                title="Made for you"
                icon={<WaveFill />}
                items={previewItems(cover)}
                headingMarginTop="mt-[26px]"
              />
            </div>
          </main>

          <div className="relative z-[55] w-full shrink-0">
            <MiniPlayer embedded />
          </div>
        </div>
      </div>

      {/* `inert` removes the shell from focus and keyboard/click interaction;
          this overlay also blocks pointer drags and wheel scrolling. The two
          together keep the preview from triggering playback or a library write. */}
      <div className="absolute inset-0 z-[100]" aria-hidden="true" />
    </div>
  );
}
