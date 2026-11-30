import { textColorForAccent, type WallpaperPalette } from "./wallpaperPalette";

const PALETTE_TOKENS = [
  "--accent-primary",
  "--accent-secondary",
  "--accent-tertiary",
  "--wallpaper-tint",
  "--wallpaper-glow",
  // Primary buttons follow the wallpaper too. The label is derived from the
  // accent at apply time so palettes saved before the label existed still work.
  "--btn-primary-bg",
  "--btn-primary-text",
] as const;

/**
 * The palette lives on the document root rather than in React state so the
 * whole UI (accents, active states, the wallpaper layer) recolours at once,
 * and so a stored palette can be applied before the app mounts.
 */
export function applyWallpaperTokens(
  id: string | null,
  palette?: WallpaperPalette | null,
): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;

  if (!id) {
    root.removeAttribute("data-wallpaper");
    for (const token of PALETTE_TOKENS) root.style.removeProperty(token);
    return;
  }

  root.dataset.wallpaper = "on";
  if (!palette) return;

  root.style.setProperty("--accent-primary", palette.accent);
  root.style.setProperty("--accent-secondary", palette.accentSoft);
  root.style.setProperty("--accent-tertiary", palette.accentFaint);
  root.style.setProperty("--wallpaper-tint", palette.tint);
  root.style.setProperty("--wallpaper-glow", palette.glow);
  // Derive the label instead of trusting a stored field: existing wallpapers
  // were saved before `onAccent` existed and would otherwise inherit a theme
  // label that may not contrast with the accent fill.
  const buttonText = textColorForAccent(palette.accent);
  if (buttonText) {
    root.style.setProperty("--btn-primary-bg", palette.accent);
    root.style.setProperty("--btn-primary-text", buttonText);
  } else {
    // Do not leave an older palette's button pair behind a new accent.
    root.style.removeProperty("--btn-primary-bg");
    root.style.removeProperty("--btn-primary-text");
  }
}
