/**
 * Album-art theme preview.
 *
 * Unlike a hand-made mock, this page imports the shipping `albumPalette` module,
 * so the colours it shows are produced by the same sampler, the same contrast
 * lift and the same custom properties the player uses. The two covers are drawn
 * locally on a canvas (no CDN, no sign-in), then read back through
 * `extractAlbumPalette` exactly as the player reads a decoded cover.
 *
 * Open `/docs/perf/album-theme.html` on the web dev server.
 */
import {
  albumPaletteTokens,
  extractAlbumPalette,
  PLAYER_BASE_RGB,
  type AlbumPalette,
} from "/src/features/player/lib/albumPalette";
import { contrastRatio, hslToRgb, parseHslColor } from "/src/shared/lib/color";

const SIZE = 512;

/** Deterministic grain, so both covers look the same on every load. */
function addGrain(
  ctx: CanvasRenderingContext2D,
  size: number,
  amount: number,
): void {
  const image = ctx.getImageData(0, 0, size, size);
  let seed = 20261130;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
  for (let i = 0; i < image.data.length; i += 4) {
    const noise = (random() - 0.5) * 255 * amount;
    image.data[i] += noise;
    image.data[i + 1] += noise;
    image.data[i + 2] += noise;
  }
  ctx.putImageData(image, 0, 0);
}

/** Deep violet / near-black cover: the case the contrast lift exists for. */
function darkCover(size: number): string {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d")!;

  ctx.fillStyle = "#06060c";
  ctx.fillRect(0, 0, size, size);

  const bloom = ctx.createRadialGradient(
    size * 0.7,
    size * 0.26,
    size * 0.02,
    size * 0.7,
    size * 0.26,
    size * 0.82,
  );
  bloom.addColorStop(0, "#6f4bff");
  bloom.addColorStop(0.32, "#3c2aa4");
  bloom.addColorStop(0.68, "rgba(23,18,58,0.9)");
  bloom.addColorStop(1, "rgba(6,6,12,0)");
  ctx.fillStyle = bloom;
  ctx.fillRect(0, 0, size, size);

  const core = ctx.createRadialGradient(
    size * 0.64,
    size * 0.3,
    0,
    size * 0.64,
    size * 0.3,
    size * 0.24,
  );
  core.addColorStop(0, "rgba(170,142,255,0.75)");
  core.addColorStop(1, "rgba(111,75,255,0)");
  ctx.fillStyle = core;
  ctx.fillRect(0, 0, size, size);

  // a small, cold shard in the opposite corner
  ctx.save();
  ctx.translate(size * 0.19, size * 0.8);
  ctx.rotate(-0.46);
  const shard = ctx.createLinearGradient(-size * 0.24, 0, size * 0.24, 0);
  shard.addColorStop(0, "rgba(24,224,190,0)");
  shard.addColorStop(0.5, "rgba(24,224,190,0.6)");
  shard.addColorStop(1, "rgba(24,224,190,0)");
  ctx.fillStyle = shard;
  ctx.beginPath();
  ctx.ellipse(0, 0, size * 0.24, size * 0.032, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // thin amber horizon
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  const horizon = ctx.createLinearGradient(size * 0.08, 0, size * 0.96, 0);
  horizon.addColorStop(0, "rgba(255,179,71,0)");
  horizon.addColorStop(0.56, "rgba(255,179,71,0.9)");
  horizon.addColorStop(1, "rgba(255,179,71,0)");
  ctx.strokeStyle = horizon;
  ctx.lineWidth = Math.max(1, size * 0.004);
  ctx.beginPath();
  ctx.moveTo(size * 0.06, size * 0.74);
  ctx.lineTo(size * 0.96, size * 0.74);
  ctx.stroke();
  ctx.restore();

  // sparse stars
  let seed = 7;
  const random = () => {
    seed = (seed * 1103515245 + 12345) >>> 0;
    return seed / 2 ** 32;
  };
  ctx.fillStyle = "rgba(255,255,255,0.8)";
  for (let i = 0; i < 90; i++) {
    const x = random() * size;
    const y = random() * size * 0.62;
    const r = random() * size * 0.0018 + size * 0.0005;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  addGrain(ctx, size, 0.04);
  return canvas.toDataURL("image/jpeg", 0.92);
}

/** Ivory / coral cover: bright pixels, a saturated subject, high lightness. */
function brightCover(size: number): string {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d")!;

  // near-white paper, deliberately low saturation so the subject wins the
  // hue vote instead of the sheet
  ctx.fillStyle = "#f5f3ef";
  ctx.fillRect(0, 0, size, size);

  const warm = ctx.createRadialGradient(
    size * 0.12,
    size * 0.1,
    0,
    size * 0.12,
    size * 0.1,
    size * 0.95,
  );
  warm.addColorStop(0, "#fffdf9");
  warm.addColorStop(0.55, "rgba(250,247,241,0.7)");
  warm.addColorStop(1, "rgba(245,243,239,0)");
  ctx.fillStyle = warm;
  ctx.fillRect(0, 0, size, size);

  // pale blue sweep along the bottom-left
  ctx.save();
  ctx.translate(size * 0.2, size * 0.82);
  ctx.rotate(-0.35);
  const sweep = ctx.createLinearGradient(-size * 0.3, 0, size * 0.3, 0);
  sweep.addColorStop(0, "rgba(122,168,214,0)");
  sweep.addColorStop(0.5, "rgba(122,168,214,0.42)");
  sweep.addColorStop(1, "rgba(122,168,214,0)");
  ctx.fillStyle = sweep;
  ctx.beginPath();
  ctx.ellipse(0, 0, size * 0.32, size * 0.05, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // the coral disc: the only strongly saturated area
  const disc = ctx.createRadialGradient(
    size * 0.58,
    size * 0.46,
    size * 0.01,
    size * 0.63,
    size * 0.53,
    size * 0.3,
  );
  disc.addColorStop(0, "#ff9a63");
  disc.addColorStop(0.55, "#fa6a3c");
  disc.addColorStop(1, "#dd331b");
  ctx.fillStyle = disc;
  ctx.beginPath();
  ctx.arc(size * 0.63, size * 0.53, size * 0.27, 0, Math.PI * 2);
  ctx.fill();

  // cream rim, so the disc reads as printed rather than pasted on
  ctx.strokeStyle = "rgba(255,246,232,0.75)";
  ctx.lineWidth = size * 0.008;
  ctx.beginPath();
  ctx.arc(size * 0.63, size * 0.53, size * 0.275, 0, Math.PI * 2);
  ctx.stroke();

  addGrain(ctx, size, 0.025);
  return canvas.toDataURL("image/jpeg", 0.92);
}

const LYRICS = [
  "Neon on the overpass",
  "headlights in the rain",
  "we were only passing through",
  "and the radio kept time",
  "every window burning gold",
  "every street a different name",
  "hold the moment, let it go",
  "the night is not the same",
  "static on the dashboard",
  "your hand against the glass",
  "we were never lost enough",
  "to turn the car around",
  "morning on the shoulder",
  "coffee going cold",
  "all the words we never said",
  "are echoing below",
  "and the city keeps on humming",
  "a song we used to know",
];
const ACTIVE_LINE = 6;
const PROGRESS = "41%";

const PLAY = `<svg width="30" height="30" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8.2 4.4c0-1 1.1-1.6 1.9-1.1l10 6.6c.8.5.8 1.7 0 2.2l-10 6.6c-.8.5-1.9-.1-1.9-1.1V4.4Z"/></svg>`;
const PREV = `<svg width="21" height="21" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M5 5h2.2v14H5z"/><path d="M19.5 6.2v11.6c0 .9-1 1.4-1.7.9l-8.4-5.8a1.1 1.1 0 0 1 0-1.8l8.4-5.8c.7-.5 1.7 0 1.7.9Z"/></svg>`;
const NEXT = `<svg width="21" height="21" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M16.8 5H19v14h-2.2z"/><path d="M4.5 6.2v11.6c0 .9 1 1.4 1.7.9l8.4-5.8a1.1 1.1 0 0 0 0-1.8L6.2 5.3c-.7-.5-1.7 0-1.7.9Z"/></svg>`;
const SHUFFLE = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 4h5v5"/><path d="M21 4 4 21"/><path d="M16 20h5v-5"/><path d="m4 4 5 5"/></svg>`;
const REPEAT = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m17 2 4 4-4 4"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/></svg>`;

interface Variant {
  key: string;
  title: string;
  detail: string;
  track: string;
  artist: string;
  art: string;
  palette: AlbumPalette;
}

function tokenRow(label: string, value: string, swatch: string): string {
  return `<div class="token">
    <span class="swatch" style="background:#0a0a0c"><i style="display:block;width:100%;height:100%;border-radius:4px;background:${swatch}"></i></span>
    <span style="min-width:0">
      <span class="token-label">${label}</span><br />
      <span class="token-value">${value}</span>
    </span>
  </div>`;
}

function cardMarkup(variant: Variant): string {
  const { palette } = variant;
  const parsed = parseHslColor(palette.accent)!;
  const rgb = hslToRgb(parsed.hue, parsed.saturation, parsed.lightness);
  const ratio = contrastRatio(rgb, PLAYER_BASE_RGB);
  const lines = LYRICS.map(
    (line, index) =>
      `<div class="line${index === ACTIVE_LINE ? " active" : ""}">${line}</div>`,
  ).join("");

  return `<article class="card">
    <header class="card-head">
      <div class="card-title">${variant.title} <span>— ${variant.detail}</span></div>
      <div class="card-meta">sampled hue ${palette.hue}°</div>
    </header>

    <div class="player">
      <div class="backdrop"><img src="${variant.art}" alt="" /></div>
      <div class="shade"></div>

      <div class="inner">
        <div class="side">
          <div class="cover-glow"><img src="${variant.art}" alt="${variant.title} cover art" /></div>
          <div class="track-meta">
            <div class="track-name">${variant.track}</div>
            <div class="track-artist">${variant.artist}</div>
          </div>
          <div class="timeline">
            <div class="track"><div class="fill" style="--progress:${PROGRESS}"></div></div>
            <div class="times"><span>1:41</span><span>4:08</span></div>
          </div>
          <div class="transport">
            <span class="icon">${SHUFFLE}</span>
            <span class="icon">${PREV}</span>
            <span class="icon play">${PLAY}</span>
            <span class="icon">${NEXT}</span>
            <span class="icon">${REPEAT}</span>
          </div>
        </div>

        <div class="lyrics">
          <div class="lines">${lines}</div>
          <div class="fog top" aria-hidden="true"></div>
          <div class="fog bottom" aria-hidden="true"></div>
        </div>
      </div>
    </div>

    <div class="tokens">
      ${tokenRow("accent", palette.accent, palette.accent)}
      ${tokenRow("glow", palette.glow, palette.glow)}
      ${tokenRow("fog", palette.fog, palette.fog)}
      <div class="ratio">
        <span class="state">Album colours on — tokens applied</span>
        <span>accent vs #0a0a0c · <strong>${ratio.toFixed(2)}:1</strong></span>
      </div>
    </div>
  </article>`;
}

async function paletteOf(art: string): Promise<AlbumPalette> {
  const image = new Image();
  image.src = art;
  await image.decode();
  return extractAlbumPalette(image);
}

const TOKEN_NAMES = ["--album-accent", "--album-glow", "--album-fog"] as const;

async function main(): Promise<void> {
  const darkArt = darkCover(SIZE);
  const brightArt = brightCover(SIZE);

  const variants: Variant[] = [
    {
      key: "dark",
      title: "Dark cover",
      detail: "near-black with deep violet",
      track: "Night Drive",
      artist: "Low Beam",
      art: darkArt,
      palette: await paletteOf(darkArt),
    },
    {
      key: "bright",
      title: "Bright cover",
      detail: "ivory field with coral",
      track: "Paper Sun",
      artist: "Coastline",
      art: brightArt,
      palette: await paletteOf(brightArt),
    },
  ];

  const host = document.getElementById("players")!;
  host.innerHTML = variants.map(cardMarkup).join("");

  const players = [...host.querySelectorAll<HTMLElement>(".player")];
  const tokens = variants.map(
    (variant) =>
      albumPaletteTokens(variant.palette) as Record<string, string> | undefined,
  );

  let enabled = true;
  const toggle = document.getElementById("toggle") as HTMLButtonElement;
  const label = toggle.querySelector(".toggle-label") as HTMLElement;

  const apply = () => {
    players.forEach((player, index) => {
      const values = tokens[index];
      for (const name of TOKEN_NAMES) {
        if (enabled && values?.[name])
          player.style.setProperty(name, values[name]!);
        else player.style.removeProperty(name);
      }
    });
    toggle.setAttribute("aria-pressed", String(enabled));
    label.textContent = enabled ? "Album colours: on" : "Album colours: off";
    host.querySelectorAll<HTMLElement>(".state").forEach((state) => {
      state.textContent = enabled
        ? "Album colours on — tokens applied"
        : "Album colours off — wallpaper accent #ff3b3b";
    });
  };

  toggle.addEventListener("click", () => {
    enabled = !enabled;
    apply();
  });

  apply();
}

void main();
