import clsx from "clsx";
import { ArrowDownLeft, ArrowUpRight, Paperclip } from "lucide-react";
import Link from "@/components/ui/link";
import type { ReactNode } from "react";
import { EMAIL_CLASS } from "@/domain/labels";
import { formatDateTime, formatDate, ago } from "@/lib/dates";
import type { EmailItem } from "@/services/queries";
import { Badge, Facts } from "./ui/primitives";

export function MailList({ emails, activeId, href }: { emails: EmailItem[]; activeId?: string; href: (id: string) => string }) {
  return (
    <ul className="space-y-1">
      {emails.map((e) => (
        <li key={e.id}>
          <Link href={href(e.id)} scroll={false} aria-current={e.id === activeId ? "true" : undefined} className={clsx("block rounded-xl px-3.5 py-3", e.id === activeId ? "bg-pine-100" : "hover:bg-canvas")}>
            <span className="flex items-center justify-between gap-2 text-sm text-muted">
              <span className="inline-flex min-w-0 items-center gap-1.5">{e.direction === "inbound" ? <ArrowDownLeft size={15} aria-label="Inkommande" /> : <ArrowUpRight size={15} aria-label="Skickat" />}<span className="truncate">{e.direction === "inbound" ? e.sender_email : e.recipient_email}</span></span>
              <span className="shrink-0">{ago(e.created_at)}</span>
            </span>
            <span className="mt-0.5 block font-medium">{e.subject}</span>
            <span className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted">{e.property_designation ?? "Inget ärende"}{e.direction === "inbound" && e.result && <Badge tone={EMAIL_CLASS[e.result.classification]!.tone}>{EMAIL_CLASS[e.result.classification]!.label}</Badge>}{e.status === "failed" && <Badge tone="danger">Misslyckades</Badge>}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export function MailView({ email, caseHref, children }: { email: EmailItem; caseHref: string | null; children?: ReactNode }) {
  const p = email.direction === "inbound" ? email.result : null;
  return (
    <article>
      <h2 className="text-lg font-semibold">{email.subject}</h2>
      <p className="mt-1 text-sm text-muted">Från {email.sender_email} till {email.recipient_email}<br />{formatDateTime(email.created_at)}{email.direction === "outbound" && ", simulerat utskick"}</p>
      {caseHref && <p className="mt-2 text-sm"><Link href={caseHref} className="font-medium underline underline-offset-4">Öppna {email.property_designation} ({email.case_number})</Link></p>}
      <div className="mt-5 max-w-prose whitespace-pre-line wrap-anywhere">{email.body_text}</div>
      {p && p.events.length > 0 && (
        <section className="mt-5 rounded-2xl bg-canvas p-4">
          <h3 className="mb-3 font-semibold">Det här har vi hittat i mejlet</h3>
          <p className="mb-3">{p.summary}</p>
          <Facts items={[
            ["Diarienummer", p.municipalCaseNumber], ["Tidsfrist", p.deadline && formatDate(p.deadline)],
            ["Begärda handlingar", p.requiredActions.length > 0 && <ul className="list-disc pl-5">{p.requiredActions.map((a) => <li key={a.title}>{a.title}</li>)}</ul>],
            ["Startbesked", p.mentionsStartNotice && "Bygget får inte påbörjas innan startbesked har getts."],
          ]} />
          {email.status === "processed" && <p className="mt-3 text-sm text-muted">Uppgifterna är registrerade i ärendet.</p>}
        </section>
      )}
      {children}

      {email.files && email.files.length > 0 && (
        <section className="mt-5 border-t border-line pt-4"><h3 className="mb-2 text-sm font-semibold">{email.files.length} bilagor</h3><ul className="space-y-1 text-sm">{email.files.map((f) => <li key={f} className="flex items-center gap-2"><Paperclip size={14} aria-hidden />{f}</li>)}</ul></section>
      )}
    </article>
  );
}
