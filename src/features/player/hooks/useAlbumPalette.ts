import { useEffect, useState } from "react";
import { useAlbumThemeEnabled } from "../store/visualModeStore";
import {
  ensureAlbumPalette,
  readAlbumPaletteCache,
  type AlbumPalette,
  type AlbumSurface,
} from "../lib/albumPalette";

export type { AlbumPalette, AlbumSurface } from "../lib/albumPalette";

/**
 * Album colours for the player.
 *
 * The palette is never reset to `null` when the track changes: the previous
 * colours stay until the next cover is sampled, so a song change blends from
 * one palette to the next instead of flashing back to the app accent. Cached
 * palettes resolve synchronously, which covers repeat tracks and album runs.
 */
export function useAlbumPalette(
  coverUrl: string | undefined,
  surface: AlbumSurface = "player",
): AlbumPalette | null {
  const enabled = useAlbumThemeEnabled();
  const [palette, setPalette] = useState<AlbumPalette | null>(() =>
    enabled ? readAlbumPaletteCache(coverUrl, surface) : null,
  );

  useEffect(() => {
    if (!enabled) {
      setPalette(null);
      return;
    }

    const cached = readAlbumPaletteCache(coverUrl, surface);
    if (cached) {
      setPalette(cached);
      return;
    }
    if (!coverUrl) {
      setPalette(null);
      return;
    }

    let active = true;
    void ensureAlbumPalette(coverUrl, surface).then((next) => {
      if (active) setPalette(next);
    });
    return () => {
      active = false;
    };
  }, [coverUrl, surface, enabled]);

  return palette;
}
