import type { Track } from "@/shared/types";
import type { PopularItem } from "@/features/home/hooks/usePopularTracks";
import type { LocalLibrary } from "@/features/library/local-account/store/localLibrary";
import darkCover from "./assets/cover-dark.jpg";
import brightCover from "./assets/cover-bright.jpg";

/**
 * Demo data for the shell preview.
 *
 * The preview exists to look at layout and album colour, not to fetch a real
 * catalog: the tracks are fictional and the two covers are locally generated so
 * the page works offline, signed out, and without touching the user's library.
 */

export type PreviewCover = "dark" | "bright";

const at = (minutes: number, seconds = 0) => (minutes * 60 + seconds) * 1000;

export const DARK_TRACK: Track = {
  id: "preview-dark-cover",
  title: "Midnight Static",
  artists: "Nova Vale",
  artistList: [{ name: "Nova Vale" }],
  coverUrl: darkCover,
  durationMs: at(3, 34),
  playCount: 1_284_311,
  album: { id: "preview-after-hours", title: "After Hours" },
};

export const BRIGHT_TRACK: Track = {
  id: "preview-bright-cover",
  title: "Sunlit Motion",
  artists: "Aria Bloom",
  artistList: [{ name: "Aria Bloom" }],
  coverUrl: brightCover,
  durationMs: at(3, 18),
  playCount: 942_807,
  album: { id: "preview-daybreak", title: "Daybreak" },
};

const ROW: Track[] = [
  {
    id: "preview-row-1",
    title: "Glass Horizon",
    artists: "Nova Vale",
    artistList: [{ name: "Nova Vale" }],
    coverUrl: darkCover,
    durationMs: at(4, 2),
    playCount: 88_201,
  },
  {
    id: "preview-row-2",
    title: "Paper Skies",
    artists: "Aria Bloom",
    artistList: [{ name: "Aria Bloom" }],
    coverUrl: brightCover,
    durationMs: at(2, 57),
    playCount: 61_350,
  },
  {
    id: "preview-row-3",
    title: "Neon Tide",
    artists: "Nova Vale, Ilo",
    artistList: [{ name: "Nova Vale" }, { name: "Ilo" }],
    coverUrl: darkCover,
    durationMs: at(3, 41),
    playCount: 44_018,
  },
  {
    id: "preview-row-4",
    title: "Soft Focus",
    artists: "Aria Bloom",
    artistList: [{ name: "Aria Bloom" }],
    coverUrl: brightCover,
    durationMs: at(3, 9),
    playCount: 39_762,
  },
  {
    id: "preview-row-5",
    title: "Velvet Hours",
    artists: "Nova Vale",
    artistList: [{ name: "Nova Vale" }],
    coverUrl: darkCover,
    durationMs: at(4, 26),
    playCount: 27_904,
  },
  {
    id: "preview-row-6",
    title: "Golden Hour",
    artists: "Aria Bloom, Sena",
    artistList: [{ name: "Aria Bloom" }, { name: "Sena" }],
    coverUrl: brightCover,
    durationMs: at(3, 52),
    playCount: 21_886,
  },
];

export function previewSeed(cover: PreviewCover): Track {
  return cover === "bright" ? BRIGHT_TRACK : DARK_TRACK;
}

export function previewQueue(cover: PreviewCover): Track[] {
  const seed = previewSeed(cover);
  return [seed, ...ROW.filter((track) => track.id !== seed.id)];
}

export function previewItems(cover: PreviewCover): PopularItem[] {
  return previewQueue(cover).map((track, index) => ({
    type: "track" as const,
    item: track,
    playCount: 20_000 - index * 1_733,
  }));
}

/** The library the preview sidebar reads, written under its own storage key. */
export function previewLibrary(): LocalLibrary {
  const now = new Date().toISOString();
  const glass = ROW[0];
  const paper = ROW[1];
  const item = (track: Track, index: number) => ({
    id: `preview-item-${track.id}-${index}`,
    addedAt: now,
    track,
  });
  const playlist = (id: string, title: string, tracks: Track[]) => ({
    id,
    title,
    createdAt: now,
    updatedAt: now,
    revision: 1,
    items: tracks.map(item),
  });
  return {
    playlists: [
      playlist("preview-playlist-late", "Late Night Drive", [
        DARK_TRACK,
        glass,
      ]),
      playlist("preview-playlist-sunday", "Sunday Morning", [
        BRIGHT_TRACK,
        paper,
      ]),
      playlist("preview-playlist-focus", "Focus Flow", [paper, glass]),
      playlist("preview-playlist-afterglow", "Afterglow", [DARK_TRACK, paper]),
    ],
    liked: [DARK_TRACK, BRIGHT_TRACK, glass].map((track) => ({
      trackId: track.id,
      likedAt: now,
      track,
    })),
  };
}
