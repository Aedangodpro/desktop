import { describe, expect, it } from "vitest";
import { mapChartShelves, mapHomeShelves } from "./homeCatalog";

const browse = (
  browseId: string,
  pageType: "MUSIC_PAGE_TYPE_ALBUM" | "MUSIC_PAGE_TYPE_PLAYLIST",
) => ({
  browseEndpoint: {
    browseId,
    browseEndpointContextSupportedConfigs: {
      browseEndpointContextMusicConfig: { pageType },
    },
  },
});

const playlistCard = (title: string, id: string) => ({
  musicTwoRowItemRenderer: {
    title: { runs: [{ text: title }] },
    subtitle: { runs: [{ text: "Chart" }] },
    navigationEndpoint: browse(id, "MUSIC_PAGE_TYPE_PLAYLIST"),
  },
});

const artistBrowse = (id: string) => ({
  browseEndpoint: {
    browseId: id,
    browseEndpointContextSupportedConfigs: {
      browseEndpointContextMusicConfig: {
        pageType: "MUSIC_PAGE_TYPE_ARTIST",
      },
    },
  },
});

const albumRow = (title: string, id: string, artist: string) => ({
  musicResponsiveListItemRenderer: {
    navigationEndpoint: browse(id, "MUSIC_PAGE_TYPE_ALBUM"),
    flexColumns: [
      {
        musicResponsiveListItemFlexColumnRenderer: {
          text: { runs: [{ text: title }] },
        },
      },
      {
        musicResponsiveListItemFlexColumnRenderer: {
          text: {
            runs: [
              {
                text: artist,
                navigationEndpoint: artistBrowse(`UC${id}`),
              },
            ],
          },
        },
      },
    ],
  },
});

const shelf = (title: string, contents: unknown[]) => ({
  musicCarouselShelfRenderer: {
    header: {
      musicCarouselShelfBasicHeaderRenderer: {
        title: { runs: [{ text: title }] },
      },
    },
    contents,
  },
});

describe("client home catalog", () => {
  it("reads top albums and chart playlists from the charts page", () => {
    const mapped = mapChartShelves({
      contents: [
        shelf("Video charts", [
          playlistCard("Trending 20 United States", "VLtrending"),
          playlistCard("Top 100 Music Videos", "VLvideos"),
        ]),
        shelf("Top albums", [
          albumRow("ICEMAN", "MPREb_iceman", "Drake"),
          albumRow("OTIS", "MPREb_otis", "Conway the Machine"),
        ]),
      ],
    });

    expect(mapped.chartPlaylists.map((item) => item.item.title)).toEqual([
      "Trending 20 United States",
      "Top 100 Music Videos",
    ]);
    expect(mapped.topAlbums.map((item) => item.item.title)).toEqual([
      "ICEMAN",
      "OTIS",
    ]);
    expect(mapped.topAlbums[0]).toMatchObject({
      type: "album",
      item: { artist: "Drake", albumType: "album" },
    });
  });

  it("reads the Song mixes shelf for the home playlist row", () => {
    const mapped = mapHomeShelves({
      contents: [
        shelf("Song mixes", [
          playlistCard("Country Family", "VLcountry"),
          playlistCard("Feeling happy", "VLhappy"),
        ]),
      ],
    });

    expect(mapped.map((item) => item.item.title)).toEqual([
      "Country Family",
      "Feeling happy",
    ]);
    expect(mapped[0]).toMatchObject({
      type: "playlist",
      item: { owner: "Chart" },
    });
  });

  it("ignores non-playlist shelves when a Song mixes shelf exists", () => {
    const mapped = mapHomeShelves({
      contents: [
        shelf("Top albums", [albumRow("ICEMAN", "MPREb_iceman", "Drake")]),
        shelf("Song mixes", [playlistCard("Country Family", "VLcountry")]),
      ],
    });

    expect(mapped).toHaveLength(1);
    expect(mapped[0].item.title).toBe("Country Family");
  });
});
