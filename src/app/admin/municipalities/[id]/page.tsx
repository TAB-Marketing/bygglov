import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/layout/shell";
import { Badge, Card, Facts } from "@/components/ui/primitives";
import { getDb } from "@/db/client";
import { CHANNEL, projectTypeLabel } from "@/domain/labels";
import type { SubmissionMethod } from "@/domain/types";
import { requireInternalUser } from "@/lib/session";

export const metadata: Metadata = { title: "Kommun" };

export default async function MunicipalityPage({ params }: PageProps<"/admin/municipalities/[id]">) {
  await requireInternalUser();
  const { id } = await params;
  const db = await getDb();
  const m = /^[0-9a-f-]{36}$/.test(id) ? await db.one<{ name: string; county: string; municipality_code: string; submission_method: SubmissionMethod; building_permit_email: string; max_attachment_size_mb: number; submission_instructions: string | null }>("select * from municipalities where id = $1", [id]) : undefined;
  if (!m) notFound();
  const rows = await db.rows<{ project_type: string; version: number; title: string; description: string; is_required: boolean }>(
    "select s.project_type, s.version, r.title, r.description, r.is_required from municipal_rule_sets s join municipal_requirements r on r.rule_set_id = s.id where s.municipality_id = $1 and s.is_active order by s.project_type, r.sort_order", [id]);
  return (
    <>
      <PageHeader title={m.name} subtitle={`${m.county}, kommunkod ${m.municipality_code}`} back={{ href: "/admin/municipalities", label: "Kommuner" }} />
      <div className="grid items-start gap-4 lg:grid-cols-[20rem_minmax(0,1fr)]">
        <Card title="Inskick" action={<Badge tone="warning">Exempeldata</Badge>}><Facts items={[["Kanal", CHANNEL[m.submission_method]], ["E-post", m.building_permit_email], ["Största bilagestorlek", `${m.max_attachment_size_mb} MB`], ["Instruktion", m.submission_instructions]]} /></Card>
        <Card title="Aktiva kravlistor"><div className="divide-y divide-line">{[...Map.groupBy(rows, (r) => r.project_type)].map(([type, reqs]) => <details key={type} className="py-1"><summary className="min-h-11 py-2.5 font-medium">{projectTypeLabel(type)} <span className="font-normal text-muted">version {reqs[0]!.version}, {reqs.filter((r) => r.is_required).length} obligatoriska</span></summary><ul className="space-y-2.5 pb-4 pl-4">{reqs.map((r) => <li key={r.title}><p>{r.title}{!r.is_required && <span className="text-muted"> (inte obligatorisk)</span>}</p><p className="text-sm text-muted">{r.description}</p></li>)}</ul></details>)}</div></Card>
      </div>
    </>
  );
}
