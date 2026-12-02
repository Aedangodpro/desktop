import { useEffect, useRef } from "react";
import {
  isWindowVisible,
  onWindowVisibilityChange,
} from "@/shared/utils/windowVisibility";
import styles from "./WaveRing.module.css";

export interface WaveRingProps {
  className?: string;
}

/** One grid cell of the dot field, in CSS pixels. */
const CELL = 5;
// The mark is ambient, not playback-driven: the upstream glyph idles at 15 fps
// and only raises that while playing or hovered. Nothing here reacts yet, so
// stay at the idle rate and keep the effect's CPU cost low.
const FRAME_MS = 1000 / 15;
/** Dots are batched into this many alpha levels per frame. */
const ALPHA_LEVELS = 8;
/** How fast the ripple travels outward, in radians per second. */
const WAVE_SPEED = 0.75;
/** Start mid-ripple so the first paint never reads as a perfect ellipse. */
const START_PHASE = 0.6;

const BAYER_4X4: readonly (readonly number[])[] = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
];

interface DotSample {
  x: number;
  y: number;
  /** Normalised offsets from the centre, before the contour warp. */
  nx: number;
  ny: number;
  /** Distance from the centre, measured against the ellipse radii. */
  dist: number;
  /** Direction from the centre; the contour and ripple both follow it. */
  angle: number;
  /** Isotropic distance, so the ripple rings are round in pixel space. */
  isoR: number;
  /** Stable 4x4 Bayer threshold that turns intensity into a printed dot. */
  threshold: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function smoothstep(from: number, to: number, value: number): number {
  const t = clamp((value - from) / (to - from), 0, 1);
  return t * t * (3 - 2 * t);
}

function readThemePalette(): boolean {
  const root = document.documentElement;
  if (root.dataset.theme === "light" || root.classList.contains("light")) {
    return true;
  }
  if (root.dataset.theme === "dark" || root.classList.contains("dark")) {
    return false;
  }
  // Match the stylesheet's own fallback when no theme has been stamped yet.
  return !window.matchMedia("(prefers-color-scheme: dark)").matches;
}

/**
 * Lay the field out on a regular grid once. Every cell keeps its position and
 * the values that never change; the moving contour, ripple and dither are
 * resolved per frame, so the silhouette can breathe without the grid sliding.
 */
function buildSamples(width: number, height: number): DotSample[] {
  if (width < 8 || height < 8) return [];

  const columns = Math.floor(width / CELL);
  const rows = Math.floor(height / CELL);
  if (columns < 2 || rows < 2) return [];

  const offsetX = (width - columns * CELL) / 2 + CELL / 2;
  const offsetY = (height - rows * CELL) / 2 + CELL / 2;
  const cx = width * 0.52;
  const cy = height * 0.5;
  const radiusX = width * 0.44;
  const radiusY = height * 0.43;
  const rippleScale = Math.min(radiusX, radiusY);
  const samples: DotSample[] = [];

  for (let gy = 0; gy < rows; gy += 1) {
    const py = offsetY + gy * CELL;
    const ny = (py - cy) / radiusY;
    const bayerRow = BAYER_4X4[gy & 3] ?? BAYER_4X4[0];

    for (let gx = 0; gx < columns; gx += 1) {
      const px = offsetX + gx * CELL;
      const dx = px - cx;
      const nx = dx / radiusX;
      const dist = Math.hypot(nx, ny);
      // The softest outer dots sit just past the nominal radius; nothing
      // beyond that belongs to the mark.
      if (dist > 1.12) continue;

      samples.push({
        x: px,
        y: py,
        nx,
        ny,
        dist,
        angle: Math.atan2(ny, nx),
        isoR: Math.hypot(dx, py - cy) / rippleScale,
        threshold: ((bayerRow[gx & 3] ?? 0) + 0.5) / 16,
      });
    }
  }

  return samples;
}

/**
 * An animated dithered dot-matrix wave. The mark is a wide, flat 2:1 orb: a
 * broad band of mint dots around a wavy printed lens, with ripple bands that
 * travel outward. Everything is painted in one canvas at 15 fps and batched
 * into eight alpha levels, so the whole field costs eight fills per frame.
 */
export function WaveRing({ className = "" }: WaveRingProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const host = hostRef.current;
    const canvas = canvasRef.current;
    if (!host || !canvas) return;

    let context: CanvasRenderingContext2D | null = null;
    try {
      context = canvas.getContext("2d");
    } catch {
      context = null;
    }
    if (!context) return;
    const ctx = context;

    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let reduced = motion.matches;
    let light = readThemePalette();
    let color = light ? "#3f6a2e" : "#dcf4ca";

    const buckets: number[][] = Array.from({ length: ALPHA_LEVELS }, () => []);

    let samples: DotSample[] = [];
    let width = 0;
    let height = 0;
    let pixelRatio = 0;
    let phase = START_PHASE;
    let frame = 0;
    let lastPaint = 0;
    let lastFrame = 0;
    let running = false;
    let inView = true;

    const readTheme = () => {
      light = readThemePalette();
      color = getComputedStyle(host).color.trim() || "#dcf4ca";
    };

    const draw = () => {
      if (width < 2 || height < 2) return;
      for (const bucket of buckets) bucket.length = 0;

      // The contour sways the whole silhouette so it reads as a printed mark
      // rather than a perfect ellipse.
      const wobble = 0.14;
      const drift = phase * 2.1;

      for (const dot of samples) {
        const contour =
          1 +
          wobble * Math.sin(2 * dot.angle + phase * 0.9) +
          wobble * 0.6 * Math.cos(3 * dot.angle - phase * 1.15);
        const normR = dot.dist / contour;
        if (normR > 1.05) continue;

        const ripple =
          0.5 +
          0.5 *
            Math.sin(
              dot.isoR * 6.2 -
                drift +
                Math.sin(dot.angle * 2 - phase * 0.8) * 0.9,
            );
        // The reference mark is a printed band, not a thin ring: the dots stay
        // dense from the edge of the lens almost to the rim, then break up over
        // the last few cells. The slight top bias and ripple keep it from
        // reading as a perfect stencil.
        const edgeJitter = (dot.threshold - 0.5) * 0.05;
        const band = 1 - smoothstep(0.72 + edgeJitter, 1.02, normR);
        const vertical = 1 - dot.ny * 0.11;
        // The printed band keeps two torn breaks: a wide gap in the top band
        // just left of the lens and a smaller notch at the bottom. Dimming
        // those cells leaves the sparse gaps of the crop rather than cutting
        // the contour.
        const topBreak =
          Math.exp(-Math.pow((dot.nx + 0.24) / 0.24, 2)) *
          smoothstep(0.15, 0.55, -dot.ny) *
          (1 - smoothstep(0.82, 1.0, normR));
        const bottomBreak =
          0.8 *
          Math.exp(-Math.pow((dot.nx - 0.22) / 0.2, 2)) *
          smoothstep(0.2, 0.6, dot.ny) *
          (1 - smoothstep(0.82, 1.0, normR));
        const breaks = 1 - 0.6 * Math.max(topBreak, bottomBreak);
        // The left end is a sparse tail in the crop, not a dense lobe.
        const leftTaper = 1 - 0.15 * smoothstep(0.55, 0.95, -dot.nx);
        // The crop's hole is ~39% of the field's width and ~37% of its height,
        // sits a little right of centre, and is a torn brushstroke: a notch
        // reaches up into the top band and a short tail runs right. Dim dots
        // survive inside it rather than the hole being a clean cut-out.
        const lensShift = 0.12;
        const lensX = (dot.nx - lensShift) / 0.41;
        const lensBend =
          Math.sin(dot.nx * 2.1) * 0.06 + Math.sin(dot.nx * 4.3 + 1.2) * 0.025;
        const lensY = (dot.ny - lensBend) / 0.41;
        // An ellipse reads too clean against the crop's printed hole. A small
        // angular wobble on the lens boundary gives it the same torn edge.
        const lensAngle = Math.atan2(dot.ny - lensBend, dot.nx - lensShift);
        const lensWobble =
          1 +
          0.1 * Math.sin(lensAngle * 3 + 0.8) +
          0.05 * Math.cos(lensAngle * 5 - 1.2);
        const lensBase =
          (lensX * lensX + lensY * lensY) / (lensWobble * lensWobble);
        // Subtracting these Gaussians opens the hole above the centre and at
        // its right end, leaving the field's two bright lobes and the tail.
        const lensNotch =
          1.15 *
          Math.exp(
            -Math.pow((dot.nx - 0.12) / 0.16, 2) -
              Math.pow((dot.ny - lensBend + 0.33) / 0.13, 2),
          );
        const lensTail =
          0.45 *
          Math.exp(
            -Math.pow((dot.nx - 0.55) / 0.11, 2) -
              Math.pow((dot.ny - lensBend) / 0.08, 2),
          );
        const lens = lensBase - lensNotch - lensTail;
        const lensFade = smoothstep(0.8, 1.06, lens);
        const intensity =
          Math.min(
            1,
            (0.34 + 0.66 * band) * (0.72 + 0.28 * ripple) * vertical,
          ) *
          (0.2 + 0.8 * lensFade) *
          breaks *
          leftTaper;

        if (intensity <= dot.threshold * 0.75) continue;

        // Stay below the 5px pitch even in the dense band, so the field reads
        // as separate printed dots rather than one solid mass.
        const radius = 0.65 + intensity * 1.1;
        const level = Math.min(
          ALPHA_LEVELS - 1,
          Math.floor(intensity * ALPHA_LEVELS),
        );
        buckets[level].push(dot.x, dot.y, radius);
      }

      ctx.clearRect(0, 0, width, height);
      ctx.fillStyle = color;
      const paths: Path2D[] = Array.from(
        { length: ALPHA_LEVELS },
        () => new Path2D(),
      );

      for (let level = 0; level < ALPHA_LEVELS; level += 1) {
        const bucket = buckets[level];
        if (bucket.length === 0) continue;
        const strength = (level + 0.5) / ALPHA_LEVELS;
        // The card's glass is lighter than the reference's near-black ground,
        // so the dim end is lifted a little; the shape and ripple weights are
        // the reference's.
        ctx.globalAlpha = light
          ? 0.48 + strength * 0.52
          : 0.38 + strength * 0.58;

        const path = paths[level];
        for (let index = 0; index < bucket.length; index += 3) {
          const x = bucket[index];
          const y = bucket[index + 1];
          const radius = bucket[index + 2];
          path.moveTo(x + radius, y);
          path.arc(x, y, radius, 0, Math.PI * 2);
        }
        ctx.fill(path);
      }
      ctx.globalAlpha = 1;
    };

    const measure = () => {
      const rect = host.getBoundingClientRect();
      width = rect.width;
      height = rect.height;
      if (width < 2 || height < 2) {
        samples = [];
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        return;
      }

      pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.round(width * pixelRatio));
      canvas.height = Math.max(1, Math.round(height * pixelRatio));
      ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
      readTheme();
      samples = buildSamples(width, height);
      draw();
    };

    const shouldAnimate = () =>
      !reduced &&
      inView &&
      !document.hidden &&
      isWindowVisible() &&
      samples.length > 0;

    const loop = (now: number) => {
      frame = 0;
      if (!shouldAnimate()) {
        running = false;
        return;
      }
      frame = requestAnimationFrame(loop);
      if (now - lastPaint < FRAME_MS - 2) return;

      const delta = Math.min((now - lastFrame) / 1000, 0.05);
      lastFrame = now;
      lastPaint = now;
      phase += delta * WAVE_SPEED;
      draw();
    };

    const start = () => {
      if (running || !shouldAnimate()) return;
      running = true;
      lastPaint = performance.now();
      lastFrame = lastPaint;
      frame = requestAnimationFrame(loop);
    };

    const stop = () => {
      running = false;
      cancelAnimationFrame(frame);
      frame = 0;
    };

    const sync = () => (shouldAnimate() ? start() : stop());

    measure();
    sync();

    const onResize = () => {
      const rect = host.getBoundingClientRect();
      const nextRatio = Math.min(window.devicePixelRatio || 1, 2);
      if (
        Math.abs(rect.width - width) < 0.5 &&
        Math.abs(rect.height - height) < 0.5 &&
        nextRatio === pixelRatio
      ) {
        return;
      }
      measure();
      sync();
    };

    const resizeObserver = new ResizeObserver(onResize);
    resizeObserver.observe(host);
    window.addEventListener("resize", onResize);

    const themeObserver = new MutationObserver(() => {
      readTheme();
      draw();
    });
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class", "data-theme"],
    });

    const intersectionObserver = new IntersectionObserver((entries) => {
      inView = entries.some((entry) => entry.isIntersecting);
      sync();
    });
    intersectionObserver.observe(host);

    const onVisibilityChange = () => sync();
    document.addEventListener("visibilitychange", onVisibilityChange);
    // Electron keeps the hidden window's frames alive, so the document flag
    // alone is not enough; follow the shell's window state too.
    const stopWatchingVisibility = onWindowVisibilityChange(sync);

    const onMotionChange = () => {
      reduced = motion.matches;
      if (reduced) {
        phase = START_PHASE;
        draw();
      }
      sync();
    };
    motion.addEventListener("change", onMotionChange);

    return () => {
      stop();
      resizeObserver.disconnect();
      intersectionObserver.disconnect();
      themeObserver.disconnect();
      document.removeEventListener("visibilitychange", onVisibilityChange);
      stopWatchingVisibility();
      motion.removeEventListener("change", onMotionChange);
      window.removeEventListener("resize", onResize);
    };
  }, []);

  return (
    <div
      ref={hostRef}
      aria-hidden="true"
      data-wave-ring="true"
      className={`${styles.root} ${className}`.trim()}
    >
      <span className={styles.ground} />
      <canvas ref={canvasRef} className={styles.canvas} />
    </div>
  );
}
