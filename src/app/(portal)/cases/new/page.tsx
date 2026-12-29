import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { NewCaseForm } from "@/components/cases/new-case-form";
import { PageHeader } from "@/components/layout/shell";
import { getDb } from "@/db/client";
import { DOCUMENT_LABEL } from "@/domain/labels";
import type { DocumentType } from "@/domain/types";
import { requirePortalUser } from "@/lib/session";
import { listMembers } from "@/services/queries";

export const metadata: Metadata = { title: "Nytt bygglovsärende" };

export default async function NewCasePage() {
  const user = await requirePortalUser();
  if (user.role === "viewer") redirect("/cases");
  const db = await getDb();
  const municipalities = await db.rows<{ id: string; name: string }>("select id, name from municipalities order by name collate \"C\"");
  municipalities.sort((a, b) => a.name.localeCompare(b.name, "sv"));
  const rules = await db.rows<{ municipality_id: string; project_type: string; document_type: DocumentType; is_required: boolean }>(
    "select s.municipality_id, s.project_type, r.document_type, r.is_required from municipal_rule_sets s join municipal_requirements r on r.rule_set_id = s.id where s.is_active and r.document_type is not null order by r.sort_order");
  const requirements: Record<string, { label: string; required: boolean }[]> = {};
  for (const r of rules) (requirements[`${r.municipality_id}:${r.project_type}`] ??= []).push({ label: DOCUMENT_LABEL[r.document_type], required: r.is_required });
  return (
    <>
      <PageHeader title="Nytt bygglovsärende" subtitle="Börja med projektet och kontaktpersonen. Ritningarna kan vänta." back={{ href: "/cases", label: "Bygglovsärenden" }} />
      <NewCaseForm municipalities={municipalities} members={await listMembers(db, user.organizationId)} requirements={requirements} userId={user.id} />
    </>
  );
}
