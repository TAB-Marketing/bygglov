import type { Metadata } from "next";
import { ArrowRight, BadgeCheck, CircleAlert, FolderOpen, Landmark, Plus } from "lucide-react";
import Link from "@/components/ui/link";

import { PageHeader } from "@/components/layout/shell";
import { Deadline, StatusBadge } from "@/components/cases/bits";
import { Badge, button, Card, Empty } from "@/components/ui/primitives";
import { getDb } from "@/db/client";
import { STATUS } from "@/domain/labels";
import { AT_MUNICIPALITY, CLOSED } from "@/domain/state-machine";
import { CASE_STATUSES } from "@/domain/types";
import { ago, daysUntil, today } from "@/lib/dates";
import { requirePortalUser } from "@/lib/session";
import { deadlineOf, listCases, listEvents, needsCustomer } from "@/services/queries";

export const metadata: Metadata = { title: "Översikt" };

export default async function Dashboard() {
  const user = await requirePortalUser();
  const db = await getDb();
  const [cases, events] = await Promise.all([
    listCases(db, user.organizationId),
    listEvents(db, { organizationId: user.organizationId, internal: false, limit: 7 }),
  ]);
  const waiting = cases.filter((c) => c.authorization === "pending" && !CLOSED.includes(c.status));
  const actionLabel = (c: (typeof cases)[number]) => {
    if (user.role === "viewer") return "Visa";
    switch (c.readiness.issues[0]?.code) {
      case "open_task": return "Komplettera";
      case "missing_document": return "Ladda upp";
      case "authorization": return "Skicka fullmakt";
      case "deviation": return "Se avvikelse";
      default: return "Granska";
    }
  };

  const active = cases.filter((c) => !CLOSED.includes(c.status));
  const attention = cases.filter(needsCustomer).sort((a, b) => (deadlineOf(a) ?? "9999").localeCompare(deadlineOf(b) ?? "9999") || a.last_activity_at.getTime() - b.last_activity_at.getTime());
  const atMunicipality = cases.filter((c) => AT_MUNICIPALITY.includes(c.status));
  const approved = cases.filter((c) => c.decision_type === "approved" && c.decision_date?.slice(0, 7) === today().slice(0, 7));
  const soon = attention.filter((c) => { const d = deadlineOf(c); return d && daysUntil(d) <= 7; }).length;

  const kpis = [
    { label: "Pågående ärenden", value: active.length, note: `${cases.length} totalt`, href: "/cases?visa=pagaende", icon: FolderOpen },
    { label: "Kräver åtgärd", value: attention.length, note: soon ? `${soon} med frist inom en vecka` : "Inga frister den närmaste veckan", href: "/cases?visa=atgard", icon: CircleAlert },
    { label: "Hos kommunen", value: atMunicipality.length, note: `${atMunicipality.filter((c) => c.status === "supplementation_required").length} väntar på komplettering`, href: "/cases?visa=kommun", icon: Landmark },
    { label: "Beviljade denna månad", value: approved.length, note: `${cases.filter((c) => c.decision_type === "approved").length} sedan starten`, href: "/cases?visa=manad", icon: BadgeCheck },
  ];
  const byStatus = CASE_STATUSES.map((s) => ({ s, n: cases.filter((c) => c.status === s).length })).filter((x) => x.n > 0);
  const max = Math.max(1, ...byStatus.map((x) => x.n));

  return (
    <>
      <PageHeader title="Översikt" subtitle={attention.length ? `${attention.length} ärenden behöver en insats. ${soon} med nära eller passerad tidsfrist.` : "Inga ärenden kräver åtgärd just nu."} />
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-pine-950 p-5 text-white sm:px-7 sm:py-6">
        <div className="min-w-0 flex-1 basis-64">
          <h2 className="text-xl font-semibold tracking-tight">Från ritning till beslut</h2>
          <p className="mt-1 max-w-prose text-sm text-white/85">Du lägger till handlingar och ber om fullmakt. Byggflöde granskar ansökan och följer upp kommunens svar.</p>
        </div>
        {user.role !== "viewer" && <Link href="/cases/new" className={button("primary")}><Plus size={18} aria-hidden />Nytt bygglovsärende</Link>}
      </section>
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <Card title="Att göra" action={<Link href="/cases" className={button("outline","sm")}>Alla ärenden ({cases.length})</Link>}>
          {attention.length === 0 ? <Empty title="Inget väntar på dig">Nya åtgärder dyker upp här när något behöver kompletteras.</Empty> : (
            <ul className="divide-y divide-line">
              {attention.slice(0, 8).map((c) => (
                <li key={c.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3.5 first:pt-0 last:pb-0">
                  <div className="min-w-0 basis-52 grow">
                    <p className="font-semibold"><Link className="hover:underline" href={`/cases/${c.id}`}>{c.property_designation}</Link><span className="font-normal text-muted"> · {c.title}</span></p>
                    <p className="text-sm">{c.readiness.issues[0]?.title ?? c.next.title}{c.readiness.issues[0]?.code === "open_task" && <span className="text-muted"> · {c.municipality}</span>}</p>
                  </div>
                  <Deadline day={deadlineOf(c)} />
                  <StatusBadge status={c.status} />
                  <Link href={`/cases/${c.id}${c.next.tab ? `?flik=${c.next.tab}` : ""}`} className={button("outline", "sm")} aria-label={`${actionLabel(c)} ${c.property_designation}`}>{actionLabel(c)}<ArrowRight size={15} aria-hidden /></Link>
                </li>
              ))}
            </ul>
          )}
          {attention.length > 8 && <Link href="/cases?visa=atgard" className="mt-4 inline-block font-medium underline underline-offset-4">Visa alla {attention.length}</Link>}
        </Card>

        <div className="space-y-4">
          {waiting.length > 0 && <Card title="Väntar på underskrift">
            {waiting.map((c) => <Link key={c.id} href={`/cases/${c.id}?flik=fullmakt`} className="flex items-center justify-between gap-2 py-2 hover:underline">
              <span><strong>{c.property_designation}</strong><span className="block text-sm text-muted">{c.customer}</span></span>
              <span className="text-sm">Visa fullmakt →</span>
            </Link>)}
          </Card>}
          <Card title="Status i korthet">
            {kpis.map(({ label, value, note, href, icon: Icon }) => (
              <Link key={label} href={href} className="flex items-center gap-3 border-b border-line py-3 first:pt-0 last:border-0 hover:bg-canvas">
                <Icon size={18} aria-hidden className="text-pine-700" />
                <span className="flex-1 font-medium">{label}<span className="block text-sm font-normal text-muted">{note}</span></span>
                <span className="text-xl font-semibold tabular-nums">{value}</span>
              </Link>
            ))}
          </Card>
          <details className="card p-4"><summary className="font-medium">Senaste aktivitet och statistik</summary>
          <Card title="Senaste aktivitet">
            <ol className="space-y-4">
              {events.map((e) => (
                <li key={e.id}>
                  <Link href={`/cases/${e.case_id}?flik=tidslinje`} className="block rounded-lg hover:underline"><span className="font-medium">{e.title}</span></Link>
                  <p className="text-sm text-muted">{e.property_designation}, {ago(e.created_at)}</p>
                </li>
              ))}
            </ol>
          </Card>
          <Card title="Ärenden per status">
            <ul className="space-y-2.5">
              {byStatus.map(({ s, n }) => (
                <li key={s}>
                  <Link href={`/cases?status=${s}`} className="block rounded-md hover:underline">
                    <span className="flex justify-between text-sm"><span>{STATUS[s].label}</span><span className="font-semibold tabular-nums">{n}</span></span>
                    <span className="mt-1 block h-1.5 rounded-full bg-raised" aria-hidden><span className="block h-full rounded-full bg-pine-700" style={{ width: `${(n / max) * 100}%` }} /></span>
                  </Link>
                </li>
              ))}
            </ul>
          </Card></details>
        </div>
      </div>
      {user.role === "viewer" && <p className="px-2 text-sm text-muted"><Badge tone="neutral">Läsbehörighet</Badge> Du kan se alla ärenden men inte ändra dem.</p>}
    </>
  );
}
