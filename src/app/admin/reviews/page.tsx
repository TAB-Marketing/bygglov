import type { Metadata } from "next";
import Link from "@/components/ui/link";
import clsx from "clsx";
import { Deadline, StatusBadge } from "@/components/cases/bits";
import { PageHeader } from "@/components/layout/shell";
import { Badge, Empty } from "@/components/ui/primitives";
import { getDb } from "@/db/client";
import { AUTHORIZATION, projectTypeLabel } from "@/domain/labels";
import { PREPARATION } from "@/domain/state-machine";
import { ago, daysUntil } from "@/lib/dates";
import { requireInternalUser } from "@/lib/session";
import { listCases, type CaseListItem } from "@/services/queries";

export const metadata: Metadata = { title: "Granskningskö" };

export default async function ReviewsPage({ searchParams }: PageProps<"/admin/reviews">) {
  const user = await requireInternalUser();
  const all = await listCases(await getDb(), null);
  const { visa, q } = await searchParams;
  const views: Record<string, { label: string; test: (c: CaseListItem) => boolean }> = {
    ko: { label: "I kön", test: (c) => ["reviewing", "ready_for_submission", "submitting", "supplementation_review"].includes(c.status) },
    redo: { label: "Redo att skickas", test: (c) => c.status === "ready_for_submission" },
    mina: { label: "Mina", test: (c) => c.reviewer_id === user.id && PREPARATION.includes(c.status) },
    otilldelade: { label: "Ej tilldelade", test: (c) => !c.reviewer_id && PREPARATION.includes(c.status) },
    avvikelser: { label: "Avvikelser", test: (c) => c.blocking > 0 },
    fullmakt: { label: "Saknar fullmakt", test: (c) => PREPARATION.includes(c.status) && c.authorization !== "signed" },
    granska: { label: "Kompletteringar att granska", test: (c) => c.status === "supplementation_review" },
    komplettering: { label: "Kompletteringar", test: (c) => c.status === "supplementation_required" || c.status === "supplementation_review" },
    frist: { label: "Frist inom en vecka", test: (c) => c.municipal_deadline !== null && daysUntil(c.municipal_deadline) <= 7 },
    alla: { label: "Alla ärenden", test: () => true },
  };
  const view = typeof visa === "string" && views[visa] ? visa : "ko";
  const needle = typeof q === "string" ? q.toLowerCase().trim() : "";
  const rows = all.filter(views[view]!.test).filter((c) => !needle || [c.property_designation, c.title, c.case_number, c.customer, c.organization, c.municipality, c.municipal_case_number].some((v) => v?.toLowerCase().includes(needle)))
    .sort((a, b) => a.last_activity_at.getTime() - b.last_activity_at.getTime());
  const result = (c: CaseListItem) => c.preflightResult === "blocked" && c.blocking > 0 ? <Badge tone="danger">{c.blocking === 1 ? "1 avvikelse" : `${c.blocking} avvikelser`}</Badge> : c.preflightResult ? <Badge tone="success">Inga AI-hinder</Badge> : <span className="text-muted">Ej aktuell</span>;
  return (
    <>
      <PageHeader title="Granskningskö" subtitle={needle ? `Sökning på "${needle}" i alla ärenden` : "Ärenden som har väntat längst visas först."} />
      <section className="card p-4 sm:p-5">
        <nav aria-label="Filter" className="flex flex-wrap gap-1.5">
          {Object.entries(views).map(([key, v]) => <Link key={key} href={`/admin/reviews?visa=${key}`} aria-current={key === view ? "true" : undefined} className={clsx("inline-flex min-h-9 items-center gap-1.5 rounded-full px-3.5 text-sm font-medium", key === view ? "bg-pine-900 text-white" : "bg-canvas hover:bg-raised")}>{v.label}<span className={clsx("tabular-nums", key === view ? "text-white/80" : "text-muted")}>{all.filter(v.test).length}</span></Link>)}
        </nav>
        {rows.length === 0 ? <div className="mt-5"><Empty title="Inga ärenden här" /></div> : (
          <>
            <table className="mt-5 hidden w-full text-left text-sm lg:table">
              <thead><tr className="bg-raised text-muted [&>th]:px-3 [&>th]:py-3 [&>th]:font-medium [&>th:first-child]:rounded-l-xl [&>th:last-child]:rounded-r-xl"><th scope="col">Fastighet</th><th scope="col">Företag</th><th scope="col">Kommun</th><th scope="col">Status</th><th scope="col">Granskning</th><th scope="col" className="hidden xl:table-cell">Fullmakt</th><th scope="col" className="hidden xl:table-cell">Granskare</th><th scope="col">Senast ändrad</th></tr></thead>
              <tbody>{rows.map((c) => (
                <tr key={c.id} className="relative border-b border-line last:border-0 hover:bg-canvas [&>td]:px-3 [&>td]:py-3">
                  <td><Link href={`/admin/reviews/${c.id}`} className="text-[0.9375rem] font-semibold after:absolute after:inset-0">{c.property_designation}</Link><span className="block text-muted">{projectTypeLabel(c.project_type)} · <span className="whitespace-nowrap">{c.case_number}</span></span></td>
                  <td>{c.organization}</td><td>{c.municipality}</td><td><StatusBadge status={c.status} />{c.submission_failed && <span className="mt-1 block font-medium text-danger">Utskick misslyckades</span>}<Deadline day={c.municipal_deadline} /></td><td>{result(c)}</td>
                  <td className="hidden xl:table-cell">{c.authorization ? <Badge tone={AUTHORIZATION[c.authorization].tone}>{AUTHORIZATION[c.authorization].label}</Badge> : <span className="text-muted">Inte skickad</span>}</td>
                  <td className="hidden xl:table-cell">{c.reviewer ?? <span className="text-muted">Ingen</span>}</td><td className="whitespace-nowrap text-muted">{ago(c.last_activity_at)}</td>
                </tr>))}</tbody>
            </table>
            <ul className="mt-4 divide-y divide-line lg:hidden">{rows.map((c) => <li key={c.id} className="relative py-4"><div className="flex flex-wrap items-start justify-between gap-2"><Link href={`/admin/reviews/${c.id}`} className="font-semibold after:absolute after:inset-0">{c.property_designation}</Link><StatusBadge status={c.status} /></div><p className="text-sm text-muted">{c.organization} · {c.municipality} · {c.case_number}</p><p className="mt-2 flex flex-wrap items-center gap-3 text-sm">{result(c)}<Deadline day={c.municipal_deadline} /></p></li>)}</ul>
          </>
        )}
      </section>
    </>
  );
}
