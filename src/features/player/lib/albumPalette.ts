import type { CSSProperties } from "react";
import { contrastRatio, hslToRgb, parseHslColor } from "@/shared/lib/color";
import { loadCoverElement } from "@/features/covers";
import { paletteFromPixels } from "@/features/settings/wallpapers/wallpaperPalette";

/**
 * A small palette read from the current cover, tuned for the surface it is
 * painted on.
 *
 * It is deliberately not a second colour system: the hues come from the same
 * `paletteFromPixels` sampler the wallpapers use, and this module only caps the
 * result so a cover cannot make the player's controls unreadable. The tokens it
 * produces are applied to the player root, never the document, so the wallpaper
 * palette keeps owning every other accent in the app.
 */
export interface AlbumPalette {
  /** progress fill, play button, and anything else that should read as "the song" */
  accent: string;
  /** glyph colour inside a filled accent button: black or white, whichever reads */
  accentInk: string;
  /** translucent light pooled under the cover */
  glow: string;
  /** very low-alpha wash for the lyrics edge bands */
  fog: string;
  /** static dark veil behind lyrics/text, stronger over a bright cover */
  veil: string;
  /** hue in degrees; kept for tests and debugging */
  hue: number;
}

/**
 * The surfaces album colour is allowed on. The fullscreen player is always
 * dark; the dock follows the app theme. Each surface is tuned against its own
 * composited base, because the same accent cannot be readable on both.
 */
export type AlbumSurface = "player" | "dock-dark" | "dock-light";

export const PLAYER_BASE_RGB = [10, 10, 12] as const;
/**
 * The dock paints an opaque --bg-primary (#0a0a0a) in the dark theme. This is
 * slightly lighter than that, so the accent floor is the conservative side.
 */
export const DOCK_DARK_BASE_RGB = [18, 18, 22] as const;
/** Light dock: opaque --bg-primary, #f5f5f7. */
export const DOCK_LIGHT_BASE_RGB = [245, 245, 247] as const;

interface SurfaceProfile {
  base: readonly [number, number, number];
  /** accepted accent lightness, searched from the source edge inward */
  min: number;
  max: number;
  /** light surfaces want a dark accent, so the search runs downward */
  darken: boolean;
}

const SURFACES: Record<AlbumSurface, SurfaceProfile> = {
  player: { base: PLAYER_BASE_RGB, min: 0.62, max: 0.78, darken: false },
  "dock-dark": { base: DOCK_DARK_BASE_RGB, min: 0.64, max: 0.8, darken: false },
  "dock-light": {
    base: DOCK_LIGHT_BASE_RGB,
    min: 0.28,
    max: 0.46,
    darken: true,
  },
};

/** WCAG AA for the 30 px play glyph and the progress fill. */
const MIN_ACCENT_CONTRAST = 4.5;
const MIN_ACCENT_SATURATION = 0.18;
const MAX_ACCENT_SATURATION = 0.86;

const SAMPLE_SIZE = 40;
export const ALBUM_PALETTE_CACHE_LIMIT = 60;

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

const wrapHue = (hue: number) => ((hue % 1) + 1) % 1;

const round = (value: number) => Math.round(value * 100) / 100;

const hsl = (hue: number, saturation: number, lightness: number) =>
  `hsl(${Math.round(wrapHue(hue) * 360)}, ${Math.round(
    saturation * 100,
  )}%, ${Math.round(lightness * 100)}%)`;

const hsla = (
  hue: number,
  saturation: number,
  lightness: number,
  alpha: number,
) =>
  `hsla(${Math.round(wrapHue(hue) * 360)}, ${Math.round(
    saturation * 100,
  )}%, ${Math.round(lightness * 100)}%, ${alpha.toFixed(2)})`;

/**
 * Find the closest lightness/saturation that clears the surface's contrast
 * floor. A deep blue looks bright on screen but measures dark, so the naive
 * accent would leave the play glyph under 3:1; that is the case this exists
 * for. If no lightness in the band clears the floor, saturation is reduced
 * before the band is abandoned, because a grey at the same lightness always
 * reads better than a saturated one at the band's edge.
 */
function readableAccent(
  hue: number,
  saturation: number,
  surface: AlbumSurface,
): { saturation: number; lightness: number } {
  const { base, min, max, darken } = SURFACES[surface];
  let candidateSaturation = saturation;
  for (let pass = 0; pass < 4; pass += 1) {
    for (let step = 0; step <= 20; step += 1) {
      const lightness = round(darken ? max - step * 0.01 : min + step * 0.01);
      if (lightness < min || lightness > max) break;
      if (
        contrastRatio(hslToRgb(hue, candidateSaturation, lightness), base) >=
        MIN_ACCENT_CONTRAST
      )
        return { saturation: candidateSaturation, lightness };
    }
    candidateSaturation = Math.max(0.06, round(candidateSaturation - 0.12));
  }
  return {
    saturation: 0.06,
    lightness: darken ? min : max,
  };
}

const WHITE: readonly [number, number, number] = [255, 255, 255];
const INK: readonly [number, number, number] = [10, 10, 12];

/** Pick the glyph colour with the higher contrast against the accent. */
function inkFor(rgb: readonly [number, number, number]): string {
  return contrastRatio(rgb, WHITE) >= contrastRatio(rgb, INK)
    ? "#ffffff"
    : "#0a0a0f";
}

/**
 * Average cover lightness. This is what decides the veil strength: a white
 * cover needs a much darker veil than a black one before the same white lyric
 * text is readable.
 */
function meanLuminance(pixels: ArrayLike<number>): number | null {
  let total = 0;
  let count = 0;
  for (let index = 0; index + 3 < pixels.length; index += 4) {
    if (pixels[index + 3] < 8) continue;
    total +=
      0.2126 * pixels[index] +
      0.7152 * pixels[index + 1] +
      0.0722 * pixels[index + 2];
    count += 1;
  }
  return count === 0 ? null : total / count / 255;
}

/**
 * Static dark veil behind lyrics. The bands are chosen from measured contrast
 * of white text over the veiled cover: a bright cover needs ~0.58 before the
 * effective backdrop reaches 4.5:1, a mid cover ~0.46, a dark cover keeps the
 * player's original 0.38–0.40 look.
 */
export function albumVeilFor(luminance: number | null): string {
  const alpha =
    luminance === null
      ? 0.4
      : luminance <= 0.28
        ? 0.38
        : luminance <= 0.55
          ? 0.46
          : 0.58;
  return `rgba(0, 0, 0, ${alpha.toFixed(2)})`;
}

/**
 * Turn sampled RGBA pixels into a surface palette. Pure, so the tuning (and the
 * contrast floor) can be tested without a canvas.
 */
export function albumPaletteFromPixels(
  pixels: ArrayLike<number>,
  surface: AlbumSurface = "player",
): AlbumPalette {
  // Reuse the wallpaper sampler for hue selection and the near-grey fallback,
  // then re-tune only lightness/saturation for the target surface.
  const source = parseHslColor(paletteFromPixels(pixels, true).accent);
  if (!source) return albumPaletteFromPixels(new Uint8ClampedArray(0), surface);

  const hue = source.hue;
  // A near-grey cover keeps its quiet hue instead of being forced into colour.
  const saturation = clamp(
    source.saturation,
    MIN_ACCENT_SATURATION,
    MAX_ACCENT_SATURATION,
  );
  const tuned = readableAccent(hue, saturation, surface);
  const accentRgb = hslToRgb(hue, tuned.saturation, tuned.lightness);

  return {
    accent: hsl(hue, tuned.saturation, tuned.lightness),
    accentInk: inkFor(accentRgb),
    glow: hsla(hue, Math.min(tuned.saturation, 0.72), tuned.lightness, 0.42),
    fog: hsla(hue, Math.min(tuned.saturation, 0.6), 0.55, 0.18),
    veil: albumVeilFor(meanLuminance(pixels)),
    hue: Math.round(hue * 360),
  };
}

/** Quiet slate palette for covers with no readable colours (CORS, no art). */
export function neutralAlbumPalette(
  surface: AlbumSurface = "player",
): AlbumPalette {
  return albumPaletteFromPixels(new Uint8ClampedArray(0), surface);
}

/** Draw the cover once at thumbnail size and read its colours back. */
export function extractAlbumPalette(
  image: HTMLImageElement,
  surface: AlbumSurface = "player",
): AlbumPalette {
  try {
    const canvas = document.createElement("canvas");
    canvas.width = SAMPLE_SIZE;
    canvas.height = SAMPLE_SIZE;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) return neutralAlbumPalette(surface);
    context.drawImage(image, 0, 0, SAMPLE_SIZE, SAMPLE_SIZE);
    const { data } = context.getImageData(0, 0, SAMPLE_SIZE, SAMPLE_SIZE);
    return albumPaletteFromPixels(data, surface);
  } catch {
    return neutralAlbumPalette(surface);
  }
}

/**
 * The only custom properties the feature writes. They are all `--album-*`, so
 * the player's styles can fall back to the wallpaper accent (`--accent-primary`)
 * when the setting is off and nothing global is ever overwritten.
 */
export function albumPaletteTokens(
  palette: AlbumPalette | null,
): CSSProperties | undefined {
  if (!palette) return undefined;
  return {
    "--album-accent": palette.accent,
    "--album-accent-ink": palette.accentInk,
    "--album-glow": palette.glow,
    "--album-fog": palette.fog,
    "--album-veil": palette.veil,
  } as CSSProperties;
}

// --- cache -----------------------------------------------------------------
// Cached by cover identity rather than track id: a queue of tracks from the
// same album samples once, and two players (fullscreen + dock) keep separate
// variants. In-memory only — a signed cover URL is not a storage key, and the
// cache refills from the cover registry in milliseconds.

const palettes = new Map<string, AlbumPalette>();
const pending = new Map<string, Promise<AlbumPalette>>();

/**
 * A signed cover URL can carry a volatile query string (signature, expiry,
 * size). Two URLs for the same artwork should share one sample, so the key is
 * the origin and path; data: and blob: URLs are already stable.
 */
export function albumCoverCacheKey(coverUrl: string): string {
  if (!/^https?:/i.test(coverUrl)) return coverUrl;
  try {
    const url = new URL(coverUrl);
    return `${url.origin}${url.pathname}`;
  } catch {
    return coverUrl;
  }
}

export function albumPaletteCacheKey(
  coverUrl: string,
  surface: AlbumSurface = "player",
): string {
  return `${albumCoverCacheKey(coverUrl)}::${surface}`;
}

export function readAlbumPaletteCache(
  coverUrl: string | undefined,
  surface: AlbumSurface = "player",
): AlbumPalette | null {
  if (!coverUrl) return null;
  const key = albumPaletteCacheKey(coverUrl, surface);
  const hit = palettes.get(key);
  if (!hit) return null;
  // refresh LRU position
  palettes.delete(key);
  palettes.set(key, hit);
  return hit;
}

export function writeAlbumPaletteCache(
  coverUrl: string,
  palette: AlbumPalette,
  surface: AlbumSurface = "player",
): void {
  const key = albumPaletteCacheKey(coverUrl, surface);
  palettes.delete(key);
  palettes.set(key, palette);
  while (palettes.size > ALBUM_PALETTE_CACHE_LIMIT) {
    const oldest = palettes.keys().next().value;
    if (oldest === undefined) break;
    palettes.delete(oldest);
  }
}

export function albumPaletteCacheSize(): number {
  return palettes.size;
}

export function clearAlbumPaletteCache(): void {
  palettes.clear();
  pending.clear();
}

/**
 * Resolve the palette for a cover, sampling at most once per cover and surface.
 * The cover registry already decoded this image for the player, so this
 * normally performs no network work; an in-flight extraction is shared by
 * concurrent callers.
 */
export function ensureAlbumPalette(
  coverUrl: string | undefined,
  surface: AlbumSurface = "player",
): Promise<AlbumPalette> {
  const cached = readAlbumPaletteCache(coverUrl, surface);
  if (cached) return Promise.resolve(cached);
  if (!coverUrl) return Promise.resolve(neutralAlbumPalette(surface));

  const key = albumPaletteCacheKey(coverUrl, surface);
  const inFlight = pending.get(key);
  if (inFlight) return inFlight;

  const promise = loadCoverElement(coverUrl)
    .then((image) =>
      image
        ? extractAlbumPalette(image, surface)
        : neutralAlbumPalette(surface),
    )
    .catch(() => neutralAlbumPalette(surface))
    .then((palette) => {
      pending.delete(key);
      writeAlbumPaletteCache(coverUrl, palette, surface);
      return palette;
    });

  pending.set(key, promise);
  return promise;
}
