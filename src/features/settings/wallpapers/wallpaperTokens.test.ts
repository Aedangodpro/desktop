import { afterEach, describe, expect, it } from "vitest";
import { neutralWallpaperPalette } from "./wallpaperPalette";
import { applyWallpaperTokens } from "./wallpaperTokens";

const root = document.documentElement;

afterEach(() => {
  applyWallpaperTokens(null);
});

describe("applyWallpaperTokens", () => {
  it("paints the contextual accents with the wallpaper palette", () => {
    const palette = neutralWallpaperPalette(true);
    applyWallpaperTokens("aurora-drift", palette);

    expect(root.dataset.wallpaper).toBe("on");
    expect(root.style.getPropertyValue("--accent-primary")).toBe(
      palette.accent,
    );
    expect(root.style.getPropertyValue("--accent-secondary")).toBe(
      palette.accentSoft,
    );
    expect(root.style.getPropertyValue("--accent-tertiary")).toBe(
      palette.accentFaint,
    );
    expect(root.style.getPropertyValue("--wallpaper-tint")).toBe(palette.tint);
    expect(root.style.getPropertyValue("--wallpaper-glow")).toBe(palette.glow);
  });

  it("never repaints brand or theme button tokens", () => {
    applyWallpaperTokens("aurora-drift", neutralWallpaperPalette(false));

    expect(root.style.getPropertyValue("--btn-primary-bg")).toBe("");
    expect(root.style.getPropertyValue("--btn-primary-text")).toBe("");
    expect(root.style.getPropertyValue("--brand-accent")).toBe("");
    expect(root.style.getPropertyValue("--brand-stroke")).toBe("");
  });

  it("removes every override when the wallpaper is cleared", () => {
    applyWallpaperTokens("aurora-drift", neutralWallpaperPalette(false));
    applyWallpaperTokens(null);

    expect(root.dataset.wallpaper).toBeUndefined();
    expect(root.style.getPropertyValue("--accent-primary")).toBe("");
    expect(root.style.getPropertyValue("--accent-secondary")).toBe("");
    expect(root.style.getPropertyValue("--accent-tertiary")).toBe("");
    expect(root.style.getPropertyValue("--wallpaper-tint")).toBe("");
    expect(root.style.getPropertyValue("--wallpaper-glow")).toBe("");
  });
});
