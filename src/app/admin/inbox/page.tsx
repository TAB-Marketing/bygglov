import type { Metadata } from "next";
import Link from "@/components/ui/link";
import clsx from "clsx";
import { DemoSwitch } from "@/components/case/demo-switch";
import { InboxActions } from "@/components/admin/inbox-actions";
import { PageHeader } from "@/components/layout/shell";
import { MailList, MailView } from "@/components/mail";
import { Empty } from "@/components/ui/primitives";
import { getDb } from "@/db/client";
import { MATCH_LABEL, type MatchMethod } from "@/domain/email-matching";
import { isWithMunicipality } from "@/domain/state-machine";
import { toDay, today } from "@/lib/dates";
import { listEmails, type EmailItem } from "@/services/queries";
import { requireInternalUser } from "@/lib/session";

export const metadata: Metadata = { title: "Kommunmejl" };
const FOLDERS: Record<string, { label: string; test: (e: EmailItem) => boolean }> = {
  hantera: { label: "Att hantera", test: (e) => e.status === "unmatched" || e.status === "pending_review" },
  behandlade: { label: "Behandlade", test: (e) => e.status === "processed" },
  avfardade: { label: "Avfärdade", test: (e) => e.status === "dismissed" },
};

export default async function AdminInbox({ searchParams }: PageProps<"/admin/inbox">) {
  await requireInternalUser();
  const db = await getDb();
  const all = (await listEmails(db, { internal: true })).filter((e) => e.direction === "inbound");
  const { mapp, mejl } = await searchParams;
  const chosen = all.find((e) => e.id === mejl);
  const folder = typeof mapp === "string" && FOLDERS[mapp] ? mapp : chosen ? Object.keys(FOLDERS).find((k) => FOLDERS[k]!.test(chosen)) ?? "hantera" : "hantera";
  const emails = all.filter(FOLDERS[folder]!.test);
  const active = emails.find((e) => e.id === mejl) ?? emails[0];
  const open = active && FOLDERS.hantera!.test(active);
  const cases = open && !active.case_id ? await db.rows<{ id: string; label: string }>("select c.id, c.property_designation || ' · ' || c.case_number || ' · ' || m.name || ' · ' || o.name || coalesce(' · ' || c.municipal_case_number, '') as label from cases c join organizations o on o.id = c.organization_id join municipalities m on m.id = c.municipality_id where c.submitted_at is not null and c.status not in ('submitting','archived') order by c.property_designation") : [];
  const property = active?.result?.propertyDesignation;
  const kind = active?.result?.classification;
  return (
    <>
      <PageHeader title="Kommunmejl" subtitle="Säkra mejl hanteras automatiskt. Beslut och oklara mejl väntar här på dig." />
      <div className="card p-4">
        <nav aria-label="Mappar" className="mb-4 flex flex-wrap gap-1.5">{Object.entries(FOLDERS).map(([key, f]) => <Link key={key} href={`/admin/inbox?mapp=${key}`} aria-current={key === folder ? "true" : undefined} className={clsx("inline-flex min-h-9 items-center gap-1.5 rounded-full px-3.5 text-sm font-medium", key === folder ? "bg-pine-900 text-white" : "bg-canvas hover:bg-raised")}>{f.label}<span className={key === folder ? "text-white/80" : "text-muted"}>{all.filter(f.test).length}</span></Link>)}</nav>
        {!active ? <Empty title={folder === "hantera" ? "Alla mejl är hanterade" : "Mappen är tom"} /> : (
          <div className="grid gap-5 lg:grid-cols-[22rem_minmax(0,1fr)]">
            <div className="max-h-56 overflow-y-auto lg:max-h-[70dvh] lg:overflow-y-auto lg:border-r lg:border-line lg:pr-3"><MailList emails={emails} activeId={active.id} href={(id) => `/admin/inbox?mapp=${folder}&mejl=${id}`} /></div>
            <div className="min-w-0 p-1 lg:p-3">
              <MailView email={active} caseHref={active.case_id && `/admin/reviews/${active.case_id}`}>
                {active.matching_method && <p className="mt-3 text-sm text-muted">Kopplat via: {MATCH_LABEL[active.matching_method as MatchMethod].toLowerCase()}</p>}
                {!open && active.case_id && <div className="mt-4"><DemoSwitch caseId={active.case_id} label="Visa ärendet som byggföretag" /></div>}
                {open && (
                  <section className="mt-4 rounded-2xl border-2 border-lime-deep p-4">
                    <h3 className="mb-1 font-semibold">Behöver ditt beslut</h3>
                    <ul className="mb-4 list-disc pl-5">{(active.review_reasons ?? []).map((r) => <li key={r}>{r}</li>)}</ul>
                    <InboxActions key={`${active.id}:${active.case_id}`} emailId={active.id} hasCase={Boolean(active.case_id)} kind={kind && kind !== "unknown" ? kind : null} items={(active.result?.requiredActions ?? []).map((a) => ({ title: a.title, type: a.documentType }))} decisionDate={active.result?.decisionDate ?? toDay(active.created_at)} maxDate={today()} number={active.result?.municipalCaseNumber ?? active.municipal_case_number} deadline={active.result?.deadline ?? null}
                      cases={cases} suggested={property ? cases.find((c) => property.toLowerCase().endsWith(c.label.split(" · ")[0]!.toLowerCase()))?.id ?? "" : ""} canApply={active.case_status !== null && isWithMunicipality({ status: active.case_status, submitted_at: active.case_submitted_at })} />
                  </section>
                )}
              </MailView>
            </div>
          </div>
        )}
      </div>
    </>
  );
}
