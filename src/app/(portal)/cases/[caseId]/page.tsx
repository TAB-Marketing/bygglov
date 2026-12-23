import type { Metadata } from "next";
import { ArrowRight } from "lucide-react";
import Link from "@/components/ui/link";
import { notFound } from "next/navigation";
import clsx from "clsx";
import { AuthorizationActions, PreflightButton } from "@/components/case/actions";
import { DocumentsPanel, type DocView } from "@/components/case/documents-panel";
import { ProcessBar } from "@/components/case/process";
import { ReviewResults, RunProgress } from "@/components/case/review-results";
import { ArchiveButton, WithdrawButton } from "@/components/case/close-case";
import { Timeline } from "@/components/case/timeline";
import { ViewDialog } from "@/components/case/view-dialog";
import { Deadline, StatusBadge } from "@/components/cases/bits";
import { PageHeader } from "@/components/layout/shell";
import { MailList, MailView } from "@/components/mail";
import { Badge, button, Card, Empty, Facts } from "@/components/ui/primitives";
import { getDb } from "@/db/client";
import { AUTHORIZATION, CHANNEL, DOCUMENT_LABEL, projectTypeLabel } from "@/domain/labels";
import { getNextRecommendedAction, getProcessSteps, isBlocking } from "@/domain/readiness";
import { canEditDocuments, canTransition, CLOSED, isWithMunicipality } from "@/domain/state-machine";
import type { SubmissionMethod } from "@/domain/types";
import { config } from "@/lib/config";
import { ago, formatDate, formatDateTime, formatSize } from "@/lib/dates";
import { AppError } from "@/lib/errors";
import { requirePortalUser } from "@/lib/session";
import { getCaseFor, loadCaseState, type DocumentRow } from "@/services/case-state";
import { listResults } from "@/services/preflight";
import { listEmails, listEvents, listTasks } from "@/services/queries";

export const metadata: Metadata = { title: "Ärende" };
const TABS = { oversikt: "Översikt", handlingar: "Handlingar", granskning: "AI-granskning", fullmakt: "Fullmakt", kommunikation: "Kommunikation", tidslinje: "Tidslinje" };

export default async function CasePage({ params, searchParams }: PageProps<"/cases/[caseId]">) {
  const user = await requirePortalUser();
  const db = await getDb();
  const { caseId } = await params;
  const authorized = await getCaseFor(db, user, caseId).catch((e: unknown) => { if (e instanceof AppError && e.status === 404) notFound(); throw e; });
  const query = await searchParams;
  const tab = typeof query.flik === "string" && query.flik in TABS ? (query.flik as keyof typeof TABS) : "oversikt";

  // Frågorna är oberoende och ställs samtidigt, så att sidan bara väntar på den långsammaste.
  const [state, info, documents, allTasks, emails] = await Promise.all([
    loadCaseState(db, authorized),
    db.one<{ municipality: string; method: SubmissionMethod; municipality_email: string | null; customer: string; customer_email: string; customer_phone: string | null; assignee: string | null }>(
      `select m.name as municipality, m.submission_method as method, m.building_permit_email as municipality_email, cu.first_name || ' ' || cu.last_name as customer, cu.email as customer_email, cu.phone as customer_phone, p.first_name || ' ' || p.last_name as assignee
         from cases c join municipalities m on m.id = c.municipality_id join customers cu on cu.id = c.customer_id left join profiles p on p.id = c.assigned_to where c.id = $1`, [caseId]).then((row) => row!),
    tab === "handlingar" || typeof query.dok === "string" ? db.rows<DocumentRow & { uploader: string | null }>(
      "select d.*, p.first_name || ' ' || p.last_name as uploader from documents d left join profiles p on p.id = d.uploaded_by where case_id = $1 and deleted_at is null order by d.version desc, d.created_at", [caseId]) : [],
    listTasks(db, { caseId }),
    tab === "kommunikation" || tab === "oversikt" ? listEmails(db, { caseId, internal: false, limit: tab === "oversikt" ? 1 : 300 }) : [],
  ]);
  const { case: c, readiness, authorization, preflight } = state;
  const results = preflight && (tab === "oversikt" || tab === "granskning") ? await listResults(db, preflight.id) : [];
  const tasks = allTasks.filter((t) => t.status !== "completed");
  const running = preflight?.status === "queued" || preflight?.status === "processing";
  const canEdit = user.role !== "viewer";
  const canEditDocs = canEdit && canEditDocuments(c.status);
  const next = getNextRecommendedAction(c.status, readiness);
  const deadline = c.municipal_deadline ?? tasks[0]?.due_date ?? null;
  const base = `/cases/${caseId}`;
  const href = (t: string, extra = "") => `${base}?flik=${t}${extra}`;
  const viewing = typeof query.dok === "string" ? documents.find((d) => d.id === query.dok) : undefined;
  const issueTab: Record<string, string> = { missing_document: "handlingar", open_task: "handlingar", authorization: "fullmakt", preflight: "granskning", deviation: "granskning" };
  const blocking = results.filter(isBlocking);

  const docViews: DocView[] = documents.map((d) => ({
    id: d.id, groupId: d.document_group_id, type: d.document_type, name: d.original_filename, mimeType: d.mime_type, size: formatSize(d.file_size_bytes), version: d.version, isCurrent: d.is_current,
    uploaded: formatDateTime(d.created_at), by: d.source === "municipality" ? "från kommunen" : d.source === "signature" ? "skapad vid signering" : d.source === "internal_upload" ? "Byggflöde" : d.uploader ?? "", review: d.review_status, locked: d.source === "signature" || d.source === "municipality",
  }));

  return (
    <>
      <PageHeader title={c.property_designation} subtitle={`${c.title} · ${c.case_number} · ${info.municipality}`} back={{ href: "/cases", label: "Bygglovsärenden" }} />
      <section className="card p-5">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 not-last:mb-5">
          <StatusBadge status={c.status} />
          {c.municipal_case_number && <span className="text-sm">Diarienummer <span className="font-semibold">{c.municipal_case_number}</span></span>}
          <Deadline day={deadline} />
          <span className="text-sm text-muted sm:ml-auto">Uppdaterat {ago(c.last_activity_at)}</span>
        </div>
        {c.status !== "withdrawn" && c.status !== "archived" && <ProcessBar steps={getProcessSteps(c.status, readiness, authorization?.status ?? null, Boolean(c.submitted_at))} />}
      </section>
      <nav aria-label="Ärendets delar" className="flex gap-1 overflow-x-auto px-1 pb-1">
        {Object.entries(TABS).map(([key, label]) => (
          <Link key={key} href={key === "oversikt" ? base : href(key)} scroll={false} aria-current={tab === key ? "page" : undefined} className={clsx("inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-full px-4 font-medium whitespace-nowrap", tab === key ? "bg-pine-900 text-white" : "hover:bg-white")}>
            {label}{key === "handlingar" && tasks.length > 0 && <span className="rounded-full bg-danger px-1.5 text-xs leading-5 font-semibold text-white">{tasks.length}</span>}
          </Link>
        ))}
      </nav>

      {tasks.length > 0 && tab !== "handlingar" && (
        <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-warning-soft p-4">
          <div className="min-w-0 flex-1 basis-52">
            <h2 className="font-semibold">{tasks.length === 1 ? "En komplettering återstår" : `${tasks.length} kompletteringar återstår`}</h2>
            <p className="mt-1 text-sm">{tasks[0]!.title}{tasks.length > 1 && ` och ${tasks.length - 1} till`}</p>
          </div>
          <Link className={button("primary", "sm")} href={href("handlingar")}>Visa kompletteringar</Link>
        </section>
      )}
      {tab === "oversikt" && (
        <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_22rem]">
          <div className="space-y-4">
            <section className={clsx("on-pine rounded-[14px] p-6", next.waitingOn === "customer" ? "bg-pine-900 text-white" : "bg-pine-100")}>
              <h2 className="text-xl font-semibold">{next.title}</h2>
              {readiness.issues.length > 0 && next.waitingOn === "customer" && c.status !== "rejected" ? (
                <ul className="mt-4 space-y-2">
                  {readiness.issues.filter((i) => !i.waiting).map((i, n) => (
                    <li key={i.title} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white/8 py-2 pr-2 pl-4">
                      <span>{i.title}</span>
                      {issueTab[i.code] && <Link href={href(issueTab[i.code]!)} className={button(n === 0 ? "primary" : "ghost", "sm", n === 0 ? "" : "text-white hover:bg-white/15")} aria-label={`Öppna: ${i.title}`}>Öppna<ArrowRight size={15} aria-hidden /></Link>}
                    </li>
                  ))}
                </ul>
              ) : <div className="mt-1.5 max-w-prose"><p>{next.description}</p>
                {next.tab && <Link className={button("outline", "sm", "mt-3")} href={href(next.tab)}>Visa fullmakt</Link>}
              </div>}
            </section>
            <Card title="Handlingar" action={<Link href={href("handlingar")} className={button("ghost", "sm")}>Visa alla</Link>}>
              <ul className="grid gap-x-6 sm:grid-cols-2">
                {readiness.requiredDocuments.map((d) => <li key={d.type} className="flex items-center justify-between gap-2 border-b border-line py-2.5"><span>{DOCUMENT_LABEL[d.type]}</span>{d.present ? <Badge tone="success">Uppladdad</Badge> : <Badge tone="warning">Saknas</Badge>}</li>)}
              </ul>
            </Card>
            {(preflight?.status === "completed" || preflight?.status === "stale") && (
              <Card title="Granskning" action={<Link href={href("granskning")} className={button("ghost", "sm")}>Visa resultatet</Link>}>
                {!preflight.isCurrent ? <p>Underlaget har ändrats sedan senaste granskningen.</p> : blocking.length > 0 ? <ul className="list-disc space-y-1 pl-5">{blocking.map((b) => <li key={b.id}>{b.explanation}</li>)}</ul> : <p>{preflight.summary}</p>}
              </Card>
            )}
            {emails[0] && <Card title="Senaste mejlet" action={<Link href={href("kommunikation")} className={button("ghost", "sm")}>Visa alla</Link>}><MailList emails={emails.slice(0, 1)} href={(id) => href("kommunikation", `&mejl=${id}`)} /></Card>}
          </div>
          <div className="space-y-4">
            <Card title="Projekt" action={canEdit && !["submitting", "withdrawn", "archived"].includes(c.status) && <Link href={`${base}/edit`} className={button("ghost", "sm")}>Ändra uppgifter</Link>}><Facts items={[["Åtgärd", projectTypeLabel(c.project_type)], ["Husmodell", c.house_model], ["Adress", [c.property_address, c.city].filter(Boolean).join(", ")], ["Ert projektnummer", c.external_reference], ["Ansvarig", info.assignee], ["Beskrivning", c.description]]} /></Card>
            <Card title="Slutkund"><Facts items={[["Namn", info.customer], ["E-post", info.customer_email], ["Telefon", info.customer_phone], ["Fullmakt", authorization ? <Badge tone={AUTHORIZATION[authorization.status].tone}>{AUTHORIZATION[authorization.status].label}</Badge> : "Inte skickad"]]} /></Card>
            <Card title="Kommun"><Facts items={[["Kommun", info.municipality], ["Tar emot ansökan via", CHANNEL[info.method]], ["E-post (exempeladress)", info.municipality_email], ["Inskickat", c.submitted_at && formatDate(c.submitted_at)], ["Registrerat", c.registered_at && formatDate(c.registered_at)], ["Beslutsdatum", c.decision_date && formatDate(c.decision_date)]]} /></Card>
            {canEdit && canTransition(c.status, "withdrawn", "customer") && <div className="px-5"><WithdrawButton caseId={caseId} submitted={isWithMunicipality(c)} byEmail={info.method === "email"} municipality={info.municipality} /></div>}
            {canEdit && canTransition(c.status, "archived", "customer") && <div className="px-5"><ArchiveButton caseId={caseId} /></div>}
          </div>
        </div>
      )}

      {tab === "handlingar" && (
        <DocumentsPanel caseId={caseId} documents={docViews} canEdit={canEditDocs} demo={config.demoMode} maxSizeMb={config.maxFileSizeMb}
          lockedReason={canEditDocuments(c.status) ? null : CLOSED.includes(c.status) ? "Ärendet är avslutat. Handlingarna finns kvar för läsning." : "Handlingarna är låsta medan ansökan är hos kommunen. De öppnas igen om kommunen begär komplettering."}
          requirements={state.requirements.filter((r) => r.document_type !== null).map((r) => ({ type: r.document_type!, title: r.title, description: r.description, required: r.is_required }))}
          tasks={tasks.map((t) => ({ id: t.id, title: t.title, type: t.document_type, source: t.source, deadline: t.due_date && formatDate(t.due_date) }))} />
      )}

      {tab === "granskning" && (
        <Card title="AI-granskning" action={canEditDocs && !running && preflight && <PreflightButton caseId={caseId} again />}>
          {running ? <RunProgress step={preflight.step} /> : preflight?.status === "failed" ? <p className="rounded-xl bg-danger-soft px-4 py-3 text-danger">{preflight.error_message} Inget resultat har sparats. Försök igen.</p>
            : preflight ? <ReviewResults run={preflight} results={results} viewHref={(id, page) => href("granskning", `&dok=${id}&sida=${page}`)} />
            : <Empty title="Handlingarna är inte granskade"><p className="mb-4">Vi kontrollerar att alla handlingar finns och letar efter sådant som brukar leda till komplettering.</p>{canEditDocs && <PreflightButton caseId={caseId} again={false} disabled={state.documents.length === 0} />}{state.documents.length === 0 && <p className="mt-2 text-sm">Ladda upp minst en handling först.</p>}</Empty>}
        </Card>
      )}

      {tab === "fullmakt" && (
        <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_22rem]">
          <Card title="Fullmakt" action={authorization && <Badge tone={AUTHORIZATION[authorization.status].tone}>{AUTHORIZATION[authorization.status].label}</Badge>}>
            {authorization ? <div className="max-w-prose rounded-xl bg-canvas p-5 whitespace-pre-line">{authorization.authorization_text}</div> : <Empty title="Ingen fullmakt är skickad">{info.customer} behöver ge er fullmakt innan ansökan kan skickas. Länken skickas till {info.customer_email}.</Empty>}
            {canEdit && !CLOSED.includes(c.status) && <div className="mt-5"><AuthorizationActions caseId={caseId} status={authorization?.status ?? null} demo={config.demoMode} /></div>}
            <p className="mt-5 text-sm text-muted">Signeringen är simulerad och ger ingen giltig fullmakt. Texten är ett exempel som en jurist behöver granska före skarp användning.</p>
          </Card>
          {authorization && <Card title="Detaljer"><Facts items={[["Slutkund", info.customer], ["E-post", info.customer_email], ["Får företräda", user.organizationName], ["Omfattning", authorization.scope], ["Skickad", formatDateTime(authorization.requested_at)], ["Signerad", authorization.signed_at && formatDateTime(authorization.signed_at)], ["Gäller till", authorization.expires_at && formatDate(authorization.expires_at)], ["Dokument", authorization.signed_document_id && authorization.status === "signed" && <Link href={href("fullmakt", `&dok=${authorization.signed_document_id}`)} scroll={false} className="underline underline-offset-4">Visa fullmakten</Link>]]} /></Card>}
        </div>
      )}

      {tab === "kommunikation" && (
        <div className="card p-4">
          {emails.length === 0 ? <Empty title="Inga mejl ännu">Mejl till slutkunden och kommunen samlas här.</Empty> : (() => {
            const active = emails.find((e) => e.id === query.mejl) ?? emails[0]!;
            return <div className="grid gap-5 lg:grid-cols-[22rem_minmax(0,1fr)]"><MailList emails={emails} activeId={active.id} href={(id) => href("kommunikation", `&mejl=${id}`)} /><div className="min-w-0 p-3"><MailView email={active} caseHref={null} /></div></div>;
          })()}
        </div>
      )}

      {tab === "tidslinje" && <Card title="Tidslinje"><Timeline events={await listEvents(db, { caseId, internal: false })} internal={false} /></Card>}
      <ViewDialog document={viewing ? { id: viewing.id, name: viewing.original_filename, label: DOCUMENT_LABEL[viewing.document_type], mimeType: viewing.mime_type } : null} page={Number(query.sida) || 1} closeHref={href(tab)} />
    </>
  );
}
