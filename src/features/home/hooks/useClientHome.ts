import { freshFor, useCachedResource } from "@/shared/cache/useCachedResource";
import { fetchClientHome, type ClientHome } from "../lib/homeCatalog";

const EMPTY_HOME: ClientHome = {
  topTracks: [],
  topAlbums: [],
  playlists: [],
  playlistSource: "charts",
};

const HOME_POLICY = {
  isFresh: freshFor(15 * 60_000),
  maxAgeMs: 24 * 60 * 60_000,
  revalidateOnFocus: true,
};

/**
 * Home content comes from the client catalog (YouTube Music charts and home
 * shelves), not from the old `/v1/explore/*` routes: those routes were removed
 * from the API, which left every web home empty. The retry key is part of the
 * cache key so pressing Try again starts a fresh request instead of reading
 * the failed entry.
 */
export function useClientHome(retryKey = 0): {
  data: ClientHome;
  isLoading: boolean;
} {
  const { data, isLoading } = useCachedResource(
    `home:catalog:v3:${retryKey}`,
    () => fetchClientHome(),
    HOME_POLICY,
  );
  return { data: data ?? EMPTY_HOME, isLoading };
}
