import { beforeEach, describe, expect, it } from "vitest";
import { contrastRatio, hslToRgb, parseHslColor } from "@/shared/lib/color";
import {
  ALBUM_PALETTE_CACHE_LIMIT,
  DOCK_DARK_BASE_RGB,
  DOCK_LIGHT_BASE_RGB,
  PLAYER_BASE_RGB,
  albumPaletteCacheSize,
  albumPaletteFromPixels,
  albumPaletteTokens,
  clearAlbumPaletteCache,
  neutralAlbumPalette,
  readAlbumPaletteCache,
  writeAlbumPaletteCache,
  type AlbumPalette,
} from "./albumPalette";

function solidPixels(
  colour: [number, number, number],
  count: number,
): number[] {
  const pixels: number[] = [];
  for (let i = 0; i < count; i++)
    pixels.push(colour[0], colour[1], colour[2], 255);
  return pixels;
}

function accentRgb(palette: AlbumPalette): [number, number, number] {
  const hsl = parseHslColor(palette.accent);
  if (!hsl) throw new Error(`Not an hsl() accent: ${palette.accent}`);
  return hslToRgb(hsl.hue, hsl.saturation, hsl.lightness);
}

function alphaOf(colour: string): number {
  return Number(colour.split(",").pop()?.replace(")", "").trim());
}

function inkRgb(palette: AlbumPalette): [number, number, number] {
  return palette.accentInk === "#ffffff" ? [255, 255, 255] : [10, 10, 15];
}

/** the colour a white pixel becomes behind the veil */
function veiledWhite(veil: string): [number, number, number] {
  const alpha = alphaOf(veil);
  const value = Math.round(255 * (1 - alpha));
  return [value, value, value];
}

describe("albumPaletteFromPixels", () => {
  it("keeps the cover's dominant hue", () => {
    const palette = albumPaletteFromPixels([
      ...solidPixels([128, 62, 232], 180),
      ...solidPixels([22, 30, 88], 60),
    ]);

    expect(palette.hue).toBeGreaterThan(250);
    expect(palette.hue).toBeLessThan(290);
  });

  it("lifts a dark cover until the play glyph is readable", () => {
    // Navy looks bright on screen but measures dark: the naive accent clears
    // only ~3.3:1 against the player's near-black surface.
    const palette = albumPaletteFromPixels(solidPixels([0, 0, 120], 200));

    expect(
      contrastRatio(accentRgb(palette), PLAYER_BASE_RGB),
    ).toBeGreaterThanOrEqual(4.5);
  });

  it("never returns an accent bright enough to glare", () => {
    const palette = albumPaletteFromPixels(solidPixels([252, 252, 250], 200));
    const hsl = parseHslColor(palette.accent);

    expect(hsl).not.toBeNull();
    expect(hsl!.lightness).toBeLessThanOrEqual(0.78);
    expect(hsl!.lightness).toBeGreaterThanOrEqual(0.62);
  });

  it("keeps a grey cover quiet instead of inventing a colour", () => {
    const palette = albumPaletteFromPixels(solidPixels([120, 120, 120], 150));
    const hsl = parseHslColor(palette.accent);

    expect(hsl!.saturation).toBeLessThanOrEqual(0.35);
    expect(palette.accent).not.toContain("NaN");
  });

  it("tunes the accent for a light dock instead of reusing the dark accent", () => {
    const pixels = solidPixels([128, 62, 232], 200);
    const dark = albumPaletteFromPixels(pixels, "dock-dark");
    const light = albumPaletteFromPixels(pixels, "dock-light");

    expect(
      contrastRatio(accentRgb(dark), DOCK_DARK_BASE_RGB),
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      contrastRatio(accentRgb(light), DOCK_LIGHT_BASE_RGB),
    ).toBeGreaterThanOrEqual(4.5);
    expect(parseHslColor(light.accent)!.lightness).toBeLessThan(
      parseHslColor(dark.accent)!.lightness,
    );
  });

  it("picks a glyph ink that reads on the final accent", () => {
    const colours: Array<[number, number, number]> = [
      [128, 62, 232],
      [0, 0, 120],
      [252, 240, 120],
      [240, 240, 240],
    ];
    for (const colour of colours) {
      for (const surface of ["player", "dock-dark", "dock-light"] as const) {
        const palette = albumPaletteFromPixels(
          solidPixels(colour, 120),
          surface,
        );
        expect(
          contrastRatio(inkRgb(palette), accentRgb(palette)),
        ).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it("raises the veil over a bright cover until white text is readable", () => {
    const bright = albumPaletteFromPixels(solidPixels([255, 255, 255], 200));
    const dark = albumPaletteFromPixels(solidPixels([8, 8, 8], 200));

    expect(alphaOf(bright.veil)).toBeGreaterThanOrEqual(0.55);
    expect(alphaOf(dark.veil)).toBeLessThanOrEqual(0.42);
    expect(
      contrastRatio(veiledWhite(bright.veil), [255, 255, 255]),
    ).toBeGreaterThanOrEqual(4.5);
  });

  it("derives a glow and a fog from the accent, with the fog the fainter one", () => {
    const palette = albumPaletteFromPixels(solidPixels([40, 170, 140], 150));

    expect(palette.glow.startsWith("hsla(")).toBe(true);
    expect(palette.fog.startsWith("hsla(")).toBe(true);
    expect(alphaOf(palette.fog)).toBeLessThan(alphaOf(palette.glow));
    expect(palette.fog).toMatch(new RegExp(`hsla\\(${palette.hue},`));
    expect(palette.glow).toMatch(new RegExp(`hsla\\(${palette.hue},`));
  });

  it("is deterministic for the same pixels", () => {
    const pixels = [
      ...solidPixels([210, 96, 64], 40),
      ...solidPixels([30, 40, 120], 30),
    ];
    expect(albumPaletteFromPixels(pixels)).toEqual(
      albumPaletteFromPixels(pixels),
    );
  });

  it("falls back to a quiet, readable palette when nothing can be read", () => {
    const palette = neutralAlbumPalette();

    expect(palette).toEqual(albumPaletteFromPixels(new Uint8ClampedArray(0)));
    expect(
      contrastRatio(accentRgb(palette), PLAYER_BASE_RGB),
    ).toBeGreaterThanOrEqual(4.5);
  });
});

describe("albumPaletteTokens", () => {
  const palette = albumPaletteFromPixels(solidPixels([128, 62, 232], 40));

  it("writes only album-scoped properties, never the app accents", () => {
    expect(Object.keys(albumPaletteTokens(palette) ?? {}).sort()).toEqual([
      "--album-accent",
      "--album-accent-ink",
      "--album-fog",
      "--album-glow",
      "--album-veil",
    ]);
  });

  it("carries the palette values through", () => {
    expect(albumPaletteTokens(palette)).toMatchObject({
      "--album-accent": palette.accent,
      "--album-accent-ink": palette.accentInk,
      "--album-glow": palette.glow,
      "--album-fog": palette.fog,
      "--album-veil": palette.veil,
    });
  });

  it("writes nothing when there is no palette", () => {
    expect(albumPaletteTokens(null)).toBeUndefined();
  });
});

describe("album palette cache", () => {
  const palette = albumPaletteFromPixels(solidPixels([128, 62, 232], 40));

  beforeEach(() => clearAlbumPaletteCache());

  it("returns a sampled palette for the same cover", () => {
    writeAlbumPaletteCache("https://cdn/cover-a.jpg", palette);

    expect(readAlbumPaletteCache("https://cdn/cover-a.jpg")).toBe(palette);
    expect(readAlbumPaletteCache("https://cdn/cover-b.jpg")).toBeNull();
    expect(readAlbumPaletteCache(undefined)).toBeNull();
  });

  it("shares one palette when only the signed query string changed", () => {
    writeAlbumPaletteCache(
      "https://cdn/cover-a.jpg?x-signature=one&x-expires=1",
      palette,
    );

    expect(
      readAlbumPaletteCache(
        "https://cdn/cover-a.jpg?x-signature=two&x-expires=2",
      ),
    ).toBe(palette);
  });

  it("keeps a separate palette per surface", () => {
    const light = albumPaletteFromPixels(
      solidPixels([20, 20, 20], 40),
      "dock-light",
    );
    writeAlbumPaletteCache("https://cdn/cover-a.jpg", palette, "player");
    writeAlbumPaletteCache("https://cdn/cover-a.jpg", light, "dock-light");

    expect(readAlbumPaletteCache("https://cdn/cover-a.jpg")).toBe(palette);
    expect(readAlbumPaletteCache("https://cdn/cover-a.jpg", "dock-light")).toBe(
      light,
    );
    expect(
      readAlbumPaletteCache("https://cdn/cover-a.jpg", "dock-dark"),
    ).toBeNull();
  });

  it("evicts the least recently used cover", () => {
    for (let index = 0; index <= ALBUM_PALETTE_CACHE_LIMIT; index++) {
      writeAlbumPaletteCache(`https://cdn/cover-${index}.jpg`, palette);
    }

    expect(albumPaletteCacheSize()).toBe(ALBUM_PALETTE_CACHE_LIMIT);
    expect(readAlbumPaletteCache("https://cdn/cover-0.jpg")).toBeNull();
    expect(
      readAlbumPaletteCache(
        `https://cdn/cover-${ALBUM_PALETTE_CACHE_LIMIT}.jpg`,
      ),
    ).toBe(palette);
  });

  it("counts a read as recent use", () => {
    for (let index = 0; index < ALBUM_PALETTE_CACHE_LIMIT; index++) {
      writeAlbumPaletteCache(`https://cdn/cover-${index}.jpg`, palette);
    }
    readAlbumPaletteCache("https://cdn/cover-0.jpg");
    writeAlbumPaletteCache("https://cdn/new.jpg", palette);

    expect(readAlbumPaletteCache("https://cdn/cover-0.jpg")).toBe(palette);
    expect(readAlbumPaletteCache("https://cdn/cover-1.jpg")).toBeNull();
  });

  it("empties on clear", () => {
    writeAlbumPaletteCache("https://cdn/cover-a.jpg", palette);
    clearAlbumPaletteCache();

    expect(albumPaletteCacheSize()).toBe(0);
  });
});
