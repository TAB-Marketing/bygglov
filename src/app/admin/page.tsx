import type { Metadata } from "next";
import { ArrowRight, CalendarClock, ClipboardCheck, Hourglass, MailQuestion } from "lucide-react";
import Link from "@/components/ui/link";
import clsx from "clsx";
import { Deadline, StatusBadge } from "@/components/cases/bits";
import { PageHeader } from "@/components/layout/shell";
import { button, Card, Empty } from "@/components/ui/primitives";
import { getDb } from "@/db/client";
import { ago, daysUntil, formatDateTime } from "@/lib/dates";
import { listCases, deadlineOf } from "@/services/queries";
import { requireInternalUser } from "@/lib/session";

export const metadata: Metadata = { title: "Intern översikt" };

export default async function AdminHome() {
  await requireInternalUser();
  const db = await getDb();
  const cases = await listCases(db, null);
  const mail = await db.rows<{ id: string; subject: string; sender_email: string; created_at: Date; property: string | null; reason: string | null }>(
    `select e.id, e.subject, e.sender_email, e.created_at, c.property_designation as property, r.review_reasons->>0 as reason from email_messages e left join cases c on c.id = e.case_id left join email_parse_results r on r.email_message_id = e.id where e.status in ('unmatched','pending_review') order by e.created_at`);
  const sent = await db.rows<{ id: string; case_id: string; property: string; municipality: string; sent_at: Date }>(
    "select s.id, s.case_id, c.property_designation as property, m.name as municipality, s.sent_at from submissions s join cases c on c.id = s.case_id join municipalities m on m.id = c.municipality_id where s.sent_at is not null order by s.sent_at desc limit 5");

  const ready = cases.filter((c) => c.status === "ready_for_submission").sort((a, b) => a.last_activity_at.getTime() - b.last_activity_at.getTime());
  const failed = cases.filter((c) => c.submission_failed);
  const supplements = cases.filter((c) => c.status === "supplementation_review");
  const deadlines = cases.filter((c) => { const d = c.municipal_deadline; return d && daysUntil(d) <= 7; }).sort((a, b) => deadlineOf(a)!.localeCompare(deadlineOf(b)!));
  const deviations = cases.filter((c) => c.blocking > 0);
  const queue = [...new Set([...failed, ...supplements, ...ready])];

  const kpis = [
    { label: "Redo att skickas", value: ready.length, note: failed.length ? `${failed.length} efter misslyckat utskick` : "Väntar på ditt godkännande", href: "/admin/reviews?visa=redo", icon: ClipboardCheck },
    { label: "Kompletteringar att granska", value: supplements.length, note: "Nya handlingar från kunden", href: "/admin/reviews?visa=komplettering", icon: Hourglass },
    { label: "Mejl att hantera", value: mail.length, note: "Okopplade eller osäkra", href: "/admin/inbox", icon: MailQuestion },
    { label: "Frister inom en vecka", value: deadlines.length, note: "Satta av kommunen", href: "/admin/reviews?visa=frist", icon: CalendarClock },
  ];
  return (
    <>
      <PageHeader title="Intern översikt" subtitle="Det som väntar på Byggflöde just nu, för alla kunder." />
      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        {kpis.map(({ label, value, note, href, icon: Icon }, i) => (
          <Link key={label} href={href} className={clsx("card p-4 transition-colors sm:p-5", i === 0 ? "on-pine bg-pine-900 text-white hover:bg-pine-800" : "hover:bg-pine-100")}>
            <span className="flex items-start justify-between gap-2"><span className="font-medium">{label}</span><Icon size={20} strokeWidth={1.8} className={clsx("shrink-0", i === 0 ? "text-lime" : "text-pine-700")} aria-hidden /></span>
            <span className="mt-3 block text-[2rem] leading-none font-semibold tabular-nums">{value}</span><span className={clsx("mt-2 block text-sm", i === 0 ? "text-white/80" : "text-muted")}>{note}</span>
          </Link>
        ))}
      </div>
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="space-y-4">
          <Card title="Nästa i kön">
            {queue.length === 0 ? <Empty title="Kön är tom" /> : <ul className="divide-y divide-line">{queue.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3.5 first:pt-0 last:pb-0">
                <div className="min-w-0 basis-52 grow"><p className="font-semibold">{c.property_designation}<span className="font-normal text-muted"> · {c.municipality}</span></p><p className="text-sm text-muted">{c.organization}, väntat {ago(c.last_activity_at).replace("för ", "").replace(" sedan", "")}{c.submission_failed && <span className="font-medium text-danger">. Senaste utskicket misslyckades.</span>}</p></div>
                <Deadline day={c.municipal_deadline} /><StatusBadge status={c.status} />
                <Link href={`/admin/reviews/${c.id}`} className={button("primary", "sm")} aria-label={`Granska ${c.property_designation}`}>Granska<ArrowRight size={15} aria-hidden /></Link>
              </li>))}</ul>}
          </Card>
          <Card title="Avvikelser hos kunder">
            {deviations.length === 0 ? <p className="text-muted">Inga öppna avvikelser.</p> : <ul className="divide-y divide-line">{deviations.map((c) => <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-3 first:pt-0 last:pb-0"><Link href={`/admin/reviews/${c.id}`} className="font-medium underline-offset-4 hover:underline">{c.property_designation}<span className="font-normal text-muted"> · {c.organization}</span></Link><span className="text-sm">{c.blocking === 1 ? "1 blockerande avvikelse" : `${c.blocking} blockerande avvikelser`}</span></li>)}</ul>}
          </Card>
        </div>
        <div className="space-y-4">
          <Card title="Mejl som behöver en människa">
            {mail.length === 0 ? <p className="text-muted">Alla mejl är hanterade.</p> : <ul className="space-y-3">{mail.slice(0, 5).map((m) => <li key={m.id}><Link href={`/admin/inbox?mejl=${m.id}`} className="font-medium underline-offset-4 hover:underline">{m.property ?? m.subject}</Link><p className="text-sm text-muted">{m.reason}</p></li>)}</ul>}
          </Card>
          <Card title="Senaste inskicken"><ul className="space-y-3">{sent.map((s) => <li key={s.id}><Link href={`/admin/reviews/${s.case_id}`} className="font-medium underline-offset-4 hover:underline">{s.property}</Link><p className="text-sm text-muted">{s.municipality}, {formatDateTime(s.sent_at)}</p></li>)}</ul></Card>
        </div>
      </div>
    </>
  );
}
