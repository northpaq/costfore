/**
 * Cache-Control values for the API (aws-platform task 3.4). Amplify's CDN keeps a server response at the
 * edge when it allows shared caching with s-maxage, and never one marked no-store. None of these responses
 * depend on who is asking (no cookies, no sign-in), so sharing them across visitors is safe.
 */
const BROWSER = "max-age=300";

/** City-data sections and the medium's reading: the server already caches them 6 hours. */
export const CACHE_REPORT = `public, ${BROWSER}, s-maxage=21600, stale-while-revalidate=3600`;
/** Rankings change once a night, so the edge keeps them an hour at most. */
export const CACHE_RANKINGS = `public, ${BROWSER}, s-maxage=3600`;
/** Errors and bad requests: never cached anywhere, so a failure can't outlive its cause. */
export const NO_STORE = "no-store";
