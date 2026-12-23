import type { Metadata } from "next";
import { ArrowDownUp, Plus, Search } from "lucide-react";
import Link from "@/components/ui/link";
import clsx from "clsx";
import { Deadline, DocumentProgress, StatusBadge } from "@/components/cases/bits";
import { FilterForm } from "@/components/cases/filter-form";
import { PageHeader } from "@/components/layout/shell";
import { button, Empty } from "@/components/ui/primitives";
import { getDb } from "@/db/client";
import { STATUS } from "@/domain/labels";
import { AT_MUNICIPALITY, CLOSED } from "@/domain/state-machine";
import { CASE_STATUSES } from "@/domain/types";
import { ago, today } from "@/lib/dates";
import { requirePortalUser } from "@/lib/session";
import { deadlineOf, listCases, listMembers, needsCustomer, type CaseListItem } from "@/services/queries";

export const metadata: Metadata = { title: "Bygglovsärenden" };
const PAGE_SIZE = 12;

export default async function CasesPage({ searchParams }: PageProps<"/cases">) {
  const user = await requirePortalUser();
  const db = await getDb();
  const [all, members] = await Promise.all([listCases(db, user.organizationId), listMembers(db, user.organizationId)]);
  const raw = await searchParams;
  const get = (key: string) => { const v = raw[key]; return typeof v === "string" ? v : ""; };

  const views: Record<string, { label: string; test: (c: CaseListItem) => boolean }> = {
    alla: { label: "Alla", test: (c) => c.status !== "archived" || get("status") === "archived" },
    pagaende: { label: "Pågående", test: (c) => !CLOSED.includes(c.status) },
    mina: { label: "Mina", test: (c) => c.assigned_to === user.id },
    atgard: { label: "Kräver åtgärd", test: needsCustomer },
    fullmakt: { label: "Väntar på fullmakt", test: (c) => c.authorization === "pending" },
    kommun: { label: "Hos kommunen", test: (c) => AT_MUNICIPALITY.includes(c.status) },
    beviljade: { label: "Beviljade", test: (c) => c.decision_type === "approved" },
    arkiv: { label: "Arkiverade", test: (c) => c.status === "archived" },
  };
  if (get("visa") === "manad") {
    const month = today().slice(0, 7);
    views.manad = { label: "Beviljade denna månad", test: (c) => c.decision_type === "approved" && c.decision_date?.slice(0, 7) === month };
  }
  const view = views[get("visa")] ? get("visa") : "alla";
  const q = get("q").toLowerCase().trim();
  const sort = get("sortera") || "aktivitet";
  const rows = all
    .filter(views[view]!.test)
    .filter((c) => !q || [c.property_designation, c.title, c.case_number, c.customer, c.municipality, c.municipal_case_number, c.house_model].some((v) => v?.toLowerCase().includes(q)))
    .filter((c) => !get("status") || c.status === get("status"))
    .filter((c) => !get("kommun") || c.municipality === get("kommun"))
    .filter((c) => !get("ansvarig") || c.assigned_to === get("ansvarig"))
    .sort((a, b) => sort === "frist" ? (deadlineOf(a) ?? "9999").localeCompare(deadlineOf(b) ?? "9999") : sort === "nummer" ? b.case_number.localeCompare(a.case_number) : sort === "fastighet" ? a.property_designation.localeCompare(b.property_designation, "sv") : 0);
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const page = Math.min(pages, Math.max(1, Number(get("sida")) || 1));
  const visible = rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const link = (change: Record<string, string>) => {
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries({ q: get("q"), visa: view === "alla" ? "" : view, status: get("status"), kommun: get("kommun"), ansvarig: get("ansvarig"), sortera: get("sortera"), ...change })) if (v) params.set(k, v);
    return `/cases${params.size ? `?${params}` : ""}`;
  };
  const municipalities = [...new Set(all.map((c) => c.municipality))].sort((a, b) => a.localeCompare(b, "sv"));

  return (
    <>
      <PageHeader title="Bygglovsärenden" subtitle={`${all.length} ärenden hos ${user.organizationName}`} />
      <section className="card p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <nav aria-label="Snabbfilter" className="flex flex-wrap gap-1.5">
            {Object.entries(views).map(([key, v]) => (
              <Link key={key} href={link({ visa: key === "alla" ? "" : key })} scroll={false} aria-current={view === key ? "true" : undefined}
                className={clsx("inline-flex min-h-9 items-center gap-1.5 rounded-full px-3.5 text-sm font-medium transition-colors", view === key ? "bg-pine-900 text-white" : "bg-canvas hover:bg-raised")}>
                {v.label}<span className={clsx("tabular-nums", view === key ? "text-white/80" : "text-muted")}>{all.filter(v.test).length}</span>
              </Link>
            ))}
          </nav>
          {user.role !== "viewer" && <Link href="/cases/new" className={button("primary")}><Plus size={18} aria-hidden />Nytt bygglovsärende</Link>}
        </div>
        <div className="mt-4">
          <FilterForm key={JSON.stringify(raw)}>
            {view !== "alla" && <input type="hidden" name="visa" value={view} />}
            <div className="relative min-w-56 grow sm:max-w-80">
              <Search size={17} className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-muted" aria-hidden />
              <input type="search" name="q" defaultValue={get("q")} aria-label="Sök i listan" placeholder="Fastighet, kund eller nummer" className="field rounded-full pl-11" />
            </div>
            <select name="status" defaultValue={get("status")} aria-label="Status" className="field w-auto grow rounded-full sm:grow-0"><option value="">Alla statusar</option>{CASE_STATUSES.map((s) => <option key={s} value={s}>{STATUS[s].label}</option>)}</select>
            <select name="kommun" defaultValue={get("kommun")} aria-label="Kommun" className="field w-auto grow rounded-full sm:grow-0"><option value="">Alla kommuner</option>{municipalities.map((m) => <option key={m}>{m}</option>)}</select>
            <select name="ansvarig" defaultValue={get("ansvarig")} aria-label="Ansvarig" className="field w-auto grow rounded-full sm:grow-0"><option value="">Alla ansvariga</option>{members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select>
            <select name="sortera" defaultValue={get("sortera")} aria-label="Sortering" className="field w-auto grow rounded-full sm:grow-0"><option value="">Senast uppdaterad</option><option value="frist">Närmaste tidsfrist</option><option value="nummer">Ärendenummer</option><option value="fastighet">Fastighet</option></select>
            <button type="submit" className={button("outline","sm")}>Sök</button>
            {(q || get("kommun") || get("ansvarig") || get("status") || get("sortera") || view !== "alla") && <Link href="/cases" className={button("ghost","sm")}>Rensa filter</Link>}
          </FilterForm>
          <p aria-live="polite" className="mt-2 text-sm text-muted">{rows.length} av {all.length} ärenden · {views[view]!.label}</p>
        </div>

        {visible.length === 0 ? (
          <div className="mt-5"><Empty title="Inga ärenden matchar">Ändra sökningen eller <Link href="/cases" className="font-medium text-ink underline underline-offset-4">visa alla ärenden</Link>.</Empty></div>
        ) : (
          <>
            <table className="mt-5 hidden w-full text-left text-sm lg:table">
              <thead><tr className="bg-raised text-muted [&>th]:px-3 [&>th]:py-3 [&>th]:font-medium [&>th:first-child]:rounded-l-xl [&>th:last-child]:rounded-r-xl">
                <th scope="col">Fastighet</th><th scope="col">Kommun</th><th scope="col" className="hidden 2xl:table-cell">Slutkund</th><th scope="col">Status</th><th scope="col">Underlag</th><th scope="col" className="hidden xl:table-cell">Ansvarig</th><th scope="col">Tidsfrist</th><th scope="col"><span className="inline-flex items-center gap-1">Uppdaterad{sort === "aktivitet" && <ArrowDownUp size={13} aria-label="sorterad" />}</span></th>
              </tr></thead>
              <tbody>
                {visible.map((c) => (
                  <tr key={c.id} className="relative border-b border-line last:border-0 hover:bg-canvas [&>td]:px-3 [&>td]:py-3">
                    <td><Link href={`/cases/${c.id}`} className="text-[0.9375rem] font-semibold after:absolute after:inset-0">{c.property_designation}</Link><span className="block text-muted">{c.title} · <span className="whitespace-nowrap tabular-nums">{c.case_number}</span></span></td>
                    <td>{c.municipality}</td><td className="hidden 2xl:table-cell">{c.customer}</td><td><StatusBadge status={c.status} /></td><td>{c.readiness.issues[0]?.code === "open_task" ? <span className="text-sm font-medium text-warning">Komplettering återstår</span> : <DocumentProgress readiness={c.readiness} />}</td>
                    <td className="hidden xl:table-cell">{c.assignee}</td><td><Deadline day={deadlineOf(c)} /></td><td className="whitespace-nowrap text-muted">{ago(c.last_activity_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <ul className="mt-4 divide-y divide-line lg:hidden">
              {visible.map((c) => (
                <li key={c.id} className="relative py-4">
                  <div className="flex flex-wrap items-start justify-between gap-2"><Link href={`/cases/${c.id}`} className="font-semibold after:absolute after:inset-0">{c.property_designation}</Link><StatusBadge status={c.status} /></div>
                  <p className="text-sm text-muted">{c.title} · {c.municipality} · {c.case_number}</p>
                  <div className="mt-2.5 flex items-end justify-between">{c.readiness.issues[0]?.code === "open_task" ? <span className="text-sm font-medium text-warning">Komplettering återstår</span> : <DocumentProgress readiness={c.readiness} />}<Deadline day={deadlineOf(c)} /></div>
                </li>
              ))}
            </ul>
          </>
        )}
        {pages > 1 && (
          <nav aria-label="Sidor" className="mt-4 flex items-center justify-between text-sm text-muted">
            <p>Visar {(page - 1) * PAGE_SIZE + 1}–{Math.min(page * PAGE_SIZE, rows.length)} av {rows.length}</p>
            <div className="flex gap-1.5">{Array.from({ length: pages }, (_, i) => i + 1).map((n) => <Link key={n} href={link({ sida: n === 1 ? "" : String(n) })} aria-label={`Sida ${n}`} aria-current={n === page ? "page" : undefined} className={clsx("grid size-10 place-items-center rounded-lg font-medium", n === page ? "bg-pine-900 text-white" : "bg-raised text-ink hover:bg-line")}>{n}</Link>)}</div>
          </nav>
        )}
      </section>
    </>
  );
}
