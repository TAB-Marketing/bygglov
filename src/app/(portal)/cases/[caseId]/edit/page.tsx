import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { EditCaseForm } from "@/components/cases/edit-case-form";
import { PageHeader } from "@/components/layout/shell";
import { getDb } from "@/db/client";
import { AppError } from "@/lib/errors";
import { requirePortalUser } from "@/lib/session";
import { getCaseFor, loadCaseState } from "@/services/case-state";
import { isApplicationLocked } from "@/services/cases";
import { listMembers } from "@/services/queries";

export const metadata: Metadata = { title: "Ändra uppgifter" };

export default async function EditCasePage({ params }: PageProps<"/cases/[caseId]/edit">) {
  const user = await requirePortalUser();
  const db = await getDb();
  const { caseId } = await params;
  const c = await getCaseFor(db, user, caseId).catch((e: unknown) => { if (e instanceof AppError && e.status === 404) notFound(); throw e; });
  if (user.role === "viewer" || c.status === "submitting" || c.status === "archived") redirect(`/cases/${caseId}`);
  const customer = (await db.one<{ first_name: string; last_name: string; email: string; phone: string | null }>("select * from customers where id = $1", [c.customer_id]))!;
  const municipalities = await db.rows<{ id: string; name: string }>("select id, name from municipalities");
  municipalities.sort((a, b) => a.name.localeCompare(b.name, "sv"));
  const { authorization } = await loadCaseState(db, caseId);
  return (
    <>
      <PageHeader title="Ändra uppgifter" subtitle={`${c.property_designation} · ${c.case_number}`} back={{ href: `/cases/${caseId}`, label: c.property_designation }} />
      <EditCaseForm caseId={caseId} municipalities={municipalities} members={await listMembers(db, user.organizationId)} locked={isApplicationLocked(c)} authorization={authorization?.status ?? null}
        initial={{
          propertyDesignation: c.property_designation, propertyAddress: c.property_address ?? "", postalCode: c.postal_code ?? "", city: c.city ?? "", municipalityId: c.municipality_id, title: c.title, projectType: c.project_type,
          houseModel: c.house_model ?? "", description: c.description ?? "", externalReference: c.external_reference ?? "", assignedTo: c.assigned_to ?? "", firstName: customer.first_name, lastName: customer.last_name, email: customer.email, phone: customer.phone ?? "",
        }} />
    </>
  );
}
