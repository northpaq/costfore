import { normalizeBbl } from "@haunting/core";
import { rankingResponse } from "@/lib/ranking-response";
import { lookupRanking } from "@/lib/rankings";

export const dynamic = "force-dynamic";

/** A building's neighborhood ranking as JSON (mcp-server Requirement 3.1). A failure is a 503 with Retry-After. */
export async function GET(_req: Request, { params }: { params: Promise<{ bbl: string }> }) {
  const bbl = normalizeBbl((await params).bbl);
  if (bbl === null) return Response.json({ kind: "bad_request" }, { status: 400, headers: { "Cache-Control": "no-store" } });
  return rankingResponse(await lookupRanking(bbl));
}
