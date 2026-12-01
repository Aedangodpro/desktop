import { toClientTrack } from "@/shared/api";
import type { SearchResult } from "@/shared/contracts";
import type { Track } from "@/shared/types";
import { innertubeCatalog, postInnertube } from "@/shared/youtube";
import { getText } from "@/shared/youtube/innertube/innertubeJson";
import { mapInnertubeSearchResult } from "@/shared/youtube/innertube/innertubeSearchMapper";
import {
  asArray,
  asRecord,
  walkRecords,
  type JsonRecord,
} from "@/shared/utils/json";
import type { PopularItem } from "../hooks/usePopularTracks";

export interface ClientHome {
  topTracks: Track[];
  topAlbums: PopularItem[];
  playlists: PopularItem[];
}

export const EMPTY_HOME: ClientHome = {
  topTracks: [],
  topAlbums: [],
  playlists: [],
};

function shelves(body: unknown): JsonRecord[] {
  const found: JsonRecord[] = [];
  walkRecords(body, (record) => {
    const shelf = asRecord(record.musicCarouselShelfRenderer);
    if (!shelf) return false;
    found.push(shelf);
    // The contents of one shelf are its cards; nested carousels are separate.
    return true;
  });
  return found;
}

function shelfTitle(shelf: JsonRecord): string {
  return (
    getText(
      asRecord(asRecord(shelf.header)?.musicCarouselShelfBasicHeaderRenderer)
        ?.title,
    ) ?? ""
  );
}

function shelfItems(shelf: JsonRecord | undefined): SearchResult[] {
  if (!shelf) return [];
  return asArray(shelf.contents).flatMap((entry) => {
    const mapped = mapInnertubeSearchResult(entry);
    return mapped ? [mapped] : [];
  });
}

function uniqueItems(items: SearchResult[]): SearchResult[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    const key = `${item.type}:${item.id}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function toPopular(
  result: SearchResult,
  playCount: number,
): PopularItem | null {
  switch (result.type) {
    case "track":
      return {
        type: "track",
        item: toClientTrack(result),
        playCount,
      };
    case "album": {
      const artist = result.artists.map((entry) => entry.name).join(", ");
      return {
        type: "album",
        item: {
          id: result.id,
          title: result.title,
          artist,
          ...(result.artists.length > 0 ? { artistList: result.artists } : {}),
          coverUrl: result.cover?.url ?? "",
          totalTracks: 0,
          albumType: "album",
        },
        playCount,
      };
    }
    case "playlist":
      return {
        type: "playlist",
        item: {
          id: result.id,
          title: result.title,
          owner: result.author ?? "YouTube Music",
          coverUrl: result.cover?.url ?? "",
          totalTracks: 0,
        },
        playCount,
      };
    case "artist":
      return null;
  }
}

function popularItems(items: SearchResult[], limit: number): PopularItem[] {
  return uniqueItems(items)
    .flatMap((item, index) => {
      const mapped = toPopular(item, index);
      return mapped ? [mapped] : [];
    })
    .slice(0, limit);
}

export function mapChartShelves(body: unknown): {
  topAlbums: PopularItem[];
  chartPlaylists: PopularItem[];
} {
  const all = shelves(body);
  const albumShelf = all.find((shelf) => /top albums/i.test(shelfTitle(shelf)));
  const chartShelf = all.find((shelf) =>
    /video charts/i.test(shelfTitle(shelf)),
  );

  const albumItems = albumShelf
    ? shelfItems(albumShelf)
    : all.flatMap((shelf) => shelfItems(shelf));
  const playlistItems = chartShelf
    ? shelfItems(chartShelf)
    : all.flatMap((shelf) => shelfItems(shelf));

  return {
    topAlbums: popularItems(
      albumItems.filter((item) => item.type === "album"),
      20,
    ),
    chartPlaylists: popularItems(
      playlistItems.filter((item) => item.type === "playlist"),
      20,
    ),
  };
}

export function mapHomeShelves(body: unknown): PopularItem[] {
  const all = shelves(body);
  const mixesShelf = all.find((shelf) =>
    /song mixes|mixes/i.test(shelfTitle(shelf)),
  );
  const items = mixesShelf
    ? shelfItems(mixesShelf)
    : all.flatMap((shelf) => shelfItems(shelf));
  return popularItems(
    items.filter((item) => item.type === "playlist"),
    20,
  );
}

async function trendingTracks(
  playlists: PopularItem[],
  signal?: AbortSignal,
): Promise<Track[]> {
  const trending =
    playlists.find(
      (item) =>
        item.type === "playlist" && /^trending 20/i.test(item.item.title),
    ) ??
    playlists.find(
      (item) => item.type === "playlist" && /^daily top/i.test(item.item.title),
    ) ??
    playlists.find(
      (item) =>
        item.type === "playlist" &&
        /trending|top 100|daily top/i.test(item.item.title),
    ) ??
    playlists[0];

  if (trending?.type === "playlist") {
    try {
      const details = await innertubeCatalog.getPlaylist(
        trending.item.id,
        signal,
      );
      const tracks = details.tracks.map(toClientTrack).filter(isUsableTrack);
      if (tracks.length > 0) return tracks.slice(0, 20);
    } catch {
      // Fall through to a catalog search; the chart playlist can disappear.
    }
  }

  try {
    const results = await innertubeCatalog.search("top songs", "track", signal);
    return results
      .filter(
        (item): item is Extract<SearchResult, { type: "track" }> =>
          item.type === "track",
      )
      .map(toClientTrack)
      .filter(isUsableTrack)
      .slice(0, 20);
  } catch {
    return [];
  }
}

function isUsableTrack(track: Track): boolean {
  return Boolean(track.id && track.title);
}

export async function fetchClientHome(
  signal?: AbortSignal,
): Promise<ClientHome> {
  const [charts, home] = await Promise.allSettled([
    postInnertube("browse", { browseId: "FEmusic_charts" }, { signal }),
    postInnertube("browse", { browseId: "FEmusic_home" }, { signal }),
  ]);

  const chartData =
    charts.status === "fulfilled"
      ? mapChartShelves(charts.value)
      : { topAlbums: [], chartPlaylists: [] };
  const homePlaylists =
    home.status === "fulfilled" ? mapHomeShelves(home.value) : [];
  // The home shelf is a public YouTube Music row, not the listener's own daily
  // mixes. Prefer it for freshness, but keep the generic "Popular Playlists"
  // label in the UI so a guest is not told these were picked for them.
  const playlists = (
    homePlaylists.length > 0 ? homePlaylists : chartData.chartPlaylists
  ).slice(0, 20);
  const topTracks = await trendingTracks(chartData.chartPlaylists, signal);
  const catalog: ClientHome = {
    topTracks,
    topAlbums: chartData.topAlbums,
    playlists,
  };

  if (
    catalog.topTracks.length === 0 &&
    catalog.topAlbums.length === 0 &&
    catalog.playlists.length === 0
  ) {
    // Do not resolve an empty success: it would be cached as a valid home for
    // the freshness window and keep showing the failure after a transient
    // network blip. Rejecting lets the screen offer Try again immediately.
    throw new Error("HOME_CATALOG_EMPTY");
  }

  return catalog;
}
