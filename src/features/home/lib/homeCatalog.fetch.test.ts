import { beforeEach, describe, expect, it, vi } from "vitest";
import { fetchClientHome } from "./homeCatalog";

const mocks = vi.hoisted(() => ({
  postInnertube: vi.fn(),
  search: vi.fn(),
  getPlaylist: vi.fn(),
}));

vi.mock("@/shared/youtube", () => ({
  postInnertube: mocks.postInnertube,
  innertubeCatalog: {
    search: mocks.search,
    getPlaylist: mocks.getPlaylist,
  },
}));

describe("fetchClientHome", () => {
  beforeEach(() => {
    mocks.postInnertube.mockReset();
    mocks.search.mockReset();
    mocks.getPlaylist.mockReset();
  });

  it("rejects when every catalog source returns nothing", async () => {
    mocks.postInnertube.mockResolvedValue({});
    mocks.search.mockResolvedValue([]);

    await expect(fetchClientHome()).rejects.toThrow("HOME_CATALOG_EMPTY");
  });
});
