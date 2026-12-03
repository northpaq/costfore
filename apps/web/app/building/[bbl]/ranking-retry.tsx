"use client";
// Shown when the page's own ranking lookup failed: retries from the browser while the database wakes
// (aws-platform Requirement 2.5), then shows the entry, or "unavailable" if every try fails.
import { useEffect, useState } from "react";
import type { RankingLookup } from "@haunting/store";
import { loadRankingWithRetry } from "@/lib/ranking-retry";
import { RankingSection } from "./ranking-section";

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export function RankingRetry({ bbl }: { bbl: string }) {
  const [ranking, setRanking] = useState<RankingLookup | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    loadRankingWithRetry(`/api/building/${bbl}/ranking`, { fetch, sleep, signal: controller.signal }).then(setRanking, () => undefined);
    return () => controller.abort();
  }, [bbl]);
  if (ranking === null) {
    return (
      <section className="entry" id="section-ranking">
        <h2>Among its neighbors</h2>
        <p className="ash">Consulting the city&apos;s records…</p>
      </section>
    );
  }
  return <RankingSection ranking={ranking} />;
}
