import type { Metadata } from "next";
import { Simulator, type SimCase } from "@/components/admin/simulator";
import { PageHeader } from "@/components/layout/shell";
import { Card, Empty } from "@/components/ui/primitives";
import { getDb } from "@/db/client";
import type { CaseStatus } from "@/domain/types";
import { addDays, today } from "@/lib/dates";
import { requireInternalUser } from "@/lib/session";

export const metadata: Metadata = { title: "E-postsimulator" };

export default async function SimulatorPage({ searchParams }: PageProps<"/admin/email-simulator">) {
  await requireInternalUser();
  const db = await getDb();
  const rows = await db.rows<{ id: string; case_number: string; property_designation: string; municipal_case_number: string | null; status: CaseStatus; company: string; sender: string; municipality: string }>(
    `select c.*, o.name as company, m.building_permit_email as sender, m.name as municipality from cases c join organizations o on o.id = c.organization_id join municipalities m on m.id = c.municipality_id
      where c.submitted_at is not null and c.status not in ('submitting','archived') order by c.status in ('approved','rejected','withdrawn'), c.status = 'submitted' desc, c.last_activity_at desc`);
  const cases: SimCase[] = rows.map((c) => ({
    id: c.id, label: `${c.property_designation}, ${c.municipality} · ${c.company} · ${c.case_number}`, status: c.status, sender: c.sender, hasNumber: Boolean(c.municipal_case_number),
    context: { caseNumber: c.case_number, property: `${c.municipality} ${c.property_designation}`, deadline: addDays(today(), 24), municipalNumber: c.municipal_case_number ?? `BYGG ${today().slice(0, 4)}-${2000 + Number(c.case_number.slice(-4))}` },
  }));
  const { arende } = await searchParams;
  const initial = cases.find((c) => c.id === arende) ?? cases[0];
  return (
    <>
      <PageHeader title="E-postsimulator" subtitle="Skicka ett påhittat kommunmejl och se hur systemet tolkar det." />
      {initial ? <Simulator cases={cases} initialCase={initial.id} /> : <Card><Empty title="Inget ärende är hos kommunen">Skicka en ansökan först.</Empty></Card>}
    </>
  );
}
