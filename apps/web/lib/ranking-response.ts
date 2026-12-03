/** The ranking API's HTTP answer (mcp-server Requirement 3.1, aws-platform Requirement 2.5). Pure. */
import type { RankingLookup } from "@haunting/store";
import { CACHE_RANKINGS, NO_STORE } from "./cache-headers";

/** Seconds a client should wait before retrying a failed lookup: about how long the database takes to wake. */
export const RANKING_RETRY_AFTER_S = 3;

export function rankingResponse(r: RankingLookup): Response {
  if (r.kind === "error") {
    return Response.json(
      { kind: "error", source: "rankings", reason: r.reason },
      { status: 503, headers: { "Cache-Control": NO_STORE, "Retry-After": String(RANKING_RETRY_AFTER_S) } },
    );
  }
  return Response.json(r, { headers: { "Cache-Control": CACHE_RANKINGS } });
}
