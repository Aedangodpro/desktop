import { afterEach, describe, expect, it } from "vitest";
import {
  neutralWallpaperPalette,
  textColorForAccent,
} from "./wallpaperPalette";
import { applyWallpaperTokens } from "./wallpaperTokens";

const root = document.documentElement;

afterEach(() => {
  applyWallpaperTokens(null);
});

describe("applyWallpaperTokens", () => {
  it("paints primary buttons with the wallpaper palette", () => {
    const palette = neutralWallpaperPalette(true);
    applyWallpaperTokens("aurora-drift", palette);

    expect(root.dataset.wallpaper).toBe("on");
    expect(root.style.getPropertyValue("--btn-primary-bg")).toBe(
      palette.accent,
    );
    expect(root.style.getPropertyValue("--btn-primary-text")).toBe(
      textColorForAccent(palette.accent),
    );
  });

  it("derives the label for a palette saved without one", () => {
    // Shape of a palette already in localStorage: no button-label field.
    const saved = {
      ...neutralWallpaperPalette(false),
      accent: "hsl(225, 88%, 45%)",
    };
    expect("onAccent" in saved).toBe(false);

    applyWallpaperTokens("custom", saved);

    expect(root.style.getPropertyValue("--btn-primary-bg")).toBe(saved.accent);
    expect(root.style.getPropertyValue("--btn-primary-text")).toBe("#ffffff");
  });

  it("leaves the theme buttons alone when the accent is unreadable", () => {
    applyWallpaperTokens("custom", {
      ...neutralWallpaperPalette(true),
      accent: "var(--missing-accent)",
    });

    expect(root.style.getPropertyValue("--btn-primary-bg")).toBe("");
    expect(root.style.getPropertyValue("--btn-primary-text")).toBe("");
  });

  it("removes the button override when the wallpaper is cleared", () => {
    applyWallpaperTokens("aurora-drift", neutralWallpaperPalette(false));
    applyWallpaperTokens(null);

    expect(root.dataset.wallpaper).toBeUndefined();
    expect(root.style.getPropertyValue("--btn-primary-bg")).toBe("");
    expect(root.style.getPropertyValue("--btn-primary-text")).toBe("");
  });
});
