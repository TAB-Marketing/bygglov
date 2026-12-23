import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { PageHeader } from "@/components/layout/shell";
import { Badge, Card } from "@/components/ui/primitives";
import { getDb } from "@/db/client";
import { CHANNEL } from "@/domain/labels";
import type { SubmissionMethod } from "@/domain/types";
import { requireInternalUser } from "@/lib/session";

export const metadata: Metadata = { title: "Kommuner" };

export default async function MunicipalitiesPage() {
  await requireInternalUser();
  const rows = await (await getDb()).rows<{ id: string; name: string; municipality_code: string; county: string; submission_method: SubmissionMethod; building_permit_email: string; rules: number; cases: number }>(
    `select m.*, (select count(*)::int from municipal_rule_sets s where s.municipality_id = m.id and s.is_active) as rules, (select count(*)::int from cases c where c.municipality_id = m.id) as cases from municipalities m`);
  rows.sort((a, b) => a.name.localeCompare(b.name, "sv"));
  return (
    <>
      <PageHeader title="Kommuner" subtitle="Kontaktvägar och kravlistor per kommun." />
      <Card>
        <p className="mb-5 rounded-xl bg-warning-soft px-4 py-3 text-warning"><strong className="font-semibold">Allt här är exempeldata.</strong> Kanaler, adresser och krav är inte kontrollerade mot kommunerna. Verkliga, källbelagda krav behövs före första pilotkunden.</p>
        <div className="overflow-x-auto"><table className="w-full min-w-xl text-left text-sm">
          <thead><tr className="bg-raised text-muted [&>th]:px-3 [&>th]:py-3 [&>th]:font-medium [&>th:first-child]:rounded-l-xl [&>th:last-child]:rounded-r-xl"><th scope="col">Kommun</th><th scope="col">Län</th><th scope="col">Kanal</th><th scope="col">Kravlistor</th><th scope="col">Ärenden</th><th scope="col">Kontroll</th></tr></thead>
          <tbody>{rows.map((m) => <tr key={m.id} className="relative border-b border-line last:border-0 hover:bg-canvas [&>td]:px-3 [&>td]:py-3"><td><Link href={`/admin/municipalities/${m.id}`} className="font-semibold after:absolute after:inset-0">{m.name}</Link> <span className="text-muted">{m.municipality_code}</span></td><td>{m.county}</td><td>{CHANNEL[m.submission_method]}</td><td className="tabular-nums">{m.rules}</td><td className="tabular-nums">{m.cases}</td><td><Badge tone="warning">Exempeldata</Badge></td></tr>)}</tbody>
        </table></div>
      </Card>
    </>
  );
}
