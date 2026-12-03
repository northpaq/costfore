import Link from "next/link";
import { Fell } from "@/app/components/fell";
import { notFound } from "next/navigation";
import { normalizeBbl, normalizeBin } from "@haunting/core";
import { lookupRanking } from "@/lib/rankings";
import { Dossier } from "./dossier";
import { RankingRetry } from "./ranking-retry";
import { RankingSection } from "./ranking-section";
import { RecordIndex } from "./record-index";
import { MediumsReading } from "./reading";

export const dynamic = "force-dynamic";

export default async function BuildingPage({
  params,
  searchParams,
}: {
  params: Promise<{ bbl: string }>;
  searchParams: Promise<{ address?: string; q?: string; bin?: string }>;
}) {
  const bbl = normalizeBbl((await params).bbl);
  if (bbl === null) notFound();
  const { address, q, bin: rawBin } = await searchParams;
  const bin = rawBin ? normalizeBin(rawBin) : null;
  const ranking = await lookupRanking(bbl);
  const stored = ranking.kind === "error" ? null : ranking.building;
  const title = (address ?? stored?.address ?? `Building ${bbl}`).replace(/, NY, USA$/, "");

  return (
    <div className="record">
      <RecordIndex />
      <header className="record-head">
        <Link className="back" href={q ? `/?q=${encodeURIComponent(q)}` : "/"}>
          Not this building? Search again
        </Link>
        <h1>
          <Fell>{title}</Fell>
        </h1>
        <p className="ids">
          Tax lot (BBL) {bbl}
          {bin ? `, building number (BIN) ${bin}` : ""}
        </p>
      </header>
      <div className="record-body">
        {/* A failed first lookup is often the database waking up (aws-platform Requirement 2.5): retry from the browser. */}
        {ranking.kind === "error" ? <RankingRetry bbl={bbl} /> : <RankingSection ranking={ranking} />}
        <MediumsReading bbl={bbl} bin={bin} />
        <Dossier bbl={bbl} bin={bin} />
      </div>
    </div>
  );
}
