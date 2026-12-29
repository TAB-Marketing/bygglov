import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { notFound } from "next/navigation";
import clsx from "clsx";
import { CircleAlert } from "lucide-react";
import { AssignButton, DraftEditor, NoteForm, OverrideControls, ReconcileButtons, RequestDialog, SubmitDialog } from "@/components/admin/review-actions";
import { PreflightButton } from "@/components/case/actions";
import { ReviewResults, RunProgress } from "@/components/case/review-results";
import { Timeline } from "@/components/case/timeline";
import { Deadline, StatusBadge } from "@/components/cases/bits";
import { DocumentViewer } from "@/components/document-viewer";
import { PageHeader } from "@/components/layout/shell";
import { DemoSwitch } from "@/components/case/demo-switch";
import { button, Badge, Empty, Facts } from "@/components/ui/primitives";
import { getDb } from "@/db/client";
import { AUTHORIZATION, CHANNEL, DOCUMENT_LABEL, projectTypeLabel, REVIEW_STATUS } from "@/domain/labels";
import { isBlocking } from "@/domain/readiness";
import { canEditDocuments, canTransition } from "@/domain/state-machine";
import type { DocumentType, SubmissionMethod } from "@/domain/types";
import { addDays, formatDateTime, formatDate, formatSize, today } from "@/lib/dates";
import { AppError } from "@/lib/errors";
import { requireInternalUser } from "@/lib/session";
import { getCaseFor, loadCaseState } from "@/services/case-state";
import { listResults } from "@/services/preflight";
import { listEvents } from "@/services/queries";
import { currentDraft, ensureDraft, getAttachments, getSubmissionBlockers } from "@/services/submissions";

export const metadata: Metadata = { title: "Granska ärende" };
const TABS = { granskning: "Granskning", krav: "Krav", ansokan: "Ansökan", historik: "Historik" };

export default async function ReviewPage({ params, searchParams }: PageProps<"/admin/reviews/[caseId]">) {
  const user = await requireInternalUser();
  const db = await getDb();
  const { caseId } = await params;
  const authorized = await getCaseFor(db, user, caseId).catch((e: unknown) => { if (e instanceof AppError && e.status === 404) notFound(); throw e; });
  const query = await searchParams;

  const state = await loadCaseState(db, authorized);
  // Använd ett befintligt aktuellt utkast utan att ta det globala skrivlåset.
  const draft = authorized.status === "ready_for_submission"
    ? (await currentDraft(db, state)) ?? await db.tx((q) => ensureDraft(q, caseId)) : null;
  const lastStatus = authorized.status === "ready_for_submission" ? await db.one<{ old_status: string; created_at: Date }>(
    "select old_status, created_at from case_events where case_id = $1 and new_status is not null order by created_at desc limit 1", [caseId]) : null;
  const { case: c, documents, preflight, authorization } = state;
  const tab = typeof query.flik === "string" && query.flik in TABS ? (query.flik as keyof typeof TABS) : draft ? "ansokan" : "granskning";
  const info = (await db.one<{ municipality: string; method: SubmissionMethod; email: string | null; limit: number | null; instructions: string | null; verification: string; customer: string; customer_email: string; organization: string; reviewer: string | null }>(
    `select m.name as municipality, m.submission_method as method, m.building_permit_email as email, m.max_attachment_size_mb as "limit", m.submission_instructions as instructions, m.verification_status as verification,
            cu.first_name || ' ' || cu.last_name as customer, cu.email as customer_email, o.name as organization, r.first_name || ' ' || r.last_name as reviewer
       from cases c join municipalities m on m.id = c.municipality_id join customers cu on cu.id = c.customer_id join organizations o on o.id = c.organization_id left join profiles r on r.id = c.reviewer_id where c.id = $1`, [caseId]))!;
  const results = preflight ? await listResults(db, preflight.id) : [];
  const attachments = draft ? await getAttachments(db, c.case_number, draft.id) : [];
  const included = attachments.filter((a) => a.included);
  const size = included.reduce((sum, a) => sum + a.file_size_bytes, 0);
  const blockers = await getSubmissionBlockers(db, state, draft);
  if (c.reviewer_id && c.reviewer_id !== user.id) blockers.unshift("Ta granskningen innan du skickar ansökan.");
  const open = documents.find((d) => d.id === query.dok) ?? documents.find((d) => d.document_type === "site_plan") ?? documents[0];
  const page = Number(query.sida) || 1;
  const href = (change: Record<string, string>) => `/admin/reviews/${caseId}?${new URLSearchParams({ flik: tab, ...(open ? { dok: open.id } : {}), ...change })}`;
  const running = preflight?.status === "queued" || preflight?.status === "processing";
  const preparing = canEditDocuments(c.status);
  const suggestions = results.filter(isBlocking).map((r) => ({ title: r.recommendation ?? r.title, type: r.document_type as DocumentType | null }));

  return (
    <>
      <PageHeader title={c.property_designation} subtitle={`${info.organization} · ${c.case_number} · ${info.municipality}`} back={{ href: "/admin/reviews", label: "Granskningskö" }} />
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-pine-100 p-4">
        <div className="flex-1 basis-60">
          <h2 className="font-semibold">{c.status === "submitting" ? "Kontrollera leveransen" : preparing ? c.reviewer_id && c.reviewer_id !== user.id ? "Ta över granskningen för att kunna skicka" : blockers.length ? "Kontrollera vad som saknas" : "Kontrollera mejlet och bilagorna" : c.status === "approved" || c.status === "rejected" ? "Beslutet är registrerat" : c.submitted_at ? "Ansökan är inskickad" : "Ärendet är avslutat"}</h2>
          <p className="mt-1 text-sm">{preparing ? blockers[0] ?? "Läs granskningen och ansökan. Bekräfta sedan inskicket längst ned." : ["submitted", "registered", "under_municipal_review"].includes(c.status) ? "I demon kan du prova hur kommunens svar påverkar samma ärende." : "Följ ärendet i historiken eller byt till företagets vy."}</p>
        </div>
        {preparing && c.reviewer_id !== user.id && <AssignButton caseId={caseId} />}
        {["submitted", "registered", "under_municipal_review"].includes(c.status) && <Link className={button("primary")} href={`/admin/email-simulator?arende=${caseId}`}>Simulera kommunens svar</Link>}
        <DemoSwitch caseId={caseId} label="Demo · Visa som byggföretag" />
      </section>
      {lastStatus?.old_status === "submitting" && <div role="alert" className="rounded-xl bg-danger-soft p-4 text-danger">
        <strong>Senaste utskicket misslyckades · {formatDateTime(lastStatus.created_at)}</strong>
        <p>Kontrollera mottagaren och bilagorna under Ansökan innan du försöker igen.</p>
      </div>}
      <div className="review-space grid gap-4 lg:grid-cols-[15rem_minmax(0,1fr)] xl:grid-cols-[14rem_minmax(0,1fr)_25rem] 2xl:grid-cols-[16rem_minmax(0,43fr)_minmax(0,35fr)]">
        <aside className="card space-y-6 p-5 max-lg:order-2">
          <div className="space-y-3"><StatusBadge status={c.status} /><Deadline day={c.municipal_deadline} />
            <Facts items={[["Granskare", info.reviewer ?? "Ingen"], ["Åtgärd", projectTypeLabel(c.project_type)], ["Slutkund", info.customer], ["Diarienummer", c.municipal_case_number], ["Fullmakt", authorization ? <Badge tone={AUTHORIZATION[authorization.status].tone}>{AUTHORIZATION[authorization.status].label}</Badge> : "Inte skickad"], ["Kanal", CHANNEL[info.method]]]} />

          </div>
          <section><h2 className="mb-2 font-semibold">Handlingar</h2>
            {documents.length === 0 && <p className="text-sm text-muted">Inga handlingar ännu.</p>}
            <ul className="space-y-0.5">{documents.map((d) => <li key={d.id}><Link href={href({ dok: d.id })} scroll={false} aria-current={d.id === open?.id ? "true" : undefined} className={clsx("flex min-h-10 flex-wrap items-center justify-between gap-x-2 gap-y-1 rounded-lg px-2.5 py-1.5", d.id === open?.id ? "bg-pine-100 font-medium" : "hover:bg-canvas")}><span>{DOCUMENT_LABEL[d.document_type]}{d.version > 1 && <span className="text-sm font-normal text-muted"> v{d.version}</span>}</span>{d.review_status !== "passed" && <Badge tone={REVIEW_STATUS[d.review_status]!.tone}>{REVIEW_STATUS[d.review_status]!.label}</Badge>}</Link></li>)}</ul>
          </section>
          <NoteForm caseId={caseId} />
        </aside>
        <section className="card h-[70dvh] min-h-96 p-4 max-lg:order-1 xl:sticky xl:top-3 xl:h-[calc(100dvh-13rem)]" aria-label="Ritning">
          {open ? <DocumentViewer key={`${open.id}:${page}`} id={open.id} name={open.original_filename} mimeType={open.mime_type} page={page} /> : <Empty title="Ingen handling att visa" />}
        </section>
        <section className="card p-5 max-lg:order-3 lg:col-start-2 xl:col-start-auto">
          <nav aria-label="Granskningens delar" className="mb-5 flex gap-1 overflow-x-auto rounded-full bg-canvas p-1">{Object.entries(TABS).map(([key, label]) => <Link key={key} href={href({ flik: key })} scroll={false} aria-current={key === tab ? "page" : undefined} className={clsx("flex min-h-9 flex-1 items-center justify-center rounded-full px-2.5 text-sm font-medium", key === tab ? "bg-pine-900 text-white" : "hover:bg-white")}>{label}</Link>)}</nav>
          {tab === "granskning" && (running ? <RunProgress step={preflight.step} /> : <>
            {preflight?.status === "failed" && <p className="mb-4 rounded-xl bg-danger-soft px-4 py-3 text-danger">{preflight.error_message} Försök igen.</p>}
            {preflight && preflight.status !== "failed" ? <ReviewResults run={preflight} results={results} viewHref={(id, p) => href({ dok: id, sida: String(p) })} renderActions={preparing && preflight.isCurrent ? (r) => <OverrideControls id={r.id} overridden={Boolean(r.override_result)} passed={r.result === "passed"} /> : undefined} /> : !preflight && <Empty title="Ingen granskning är gjord" />}
            {preparing && documents.length > 0 && <div className="mt-5"><PreflightButton caseId={caseId} again={Boolean(preflight)} /></div>}
          </>)}
          {tab === "krav" && <div className="space-y-4">
            <p className="rounded-xl bg-warning-soft px-4 py-3 text-sm text-warning">Kraven är en generell exempelmall. De är inte hämtade från {info.municipality} och får inte användas för en verklig ansökan.</p>
            <ul className="divide-y divide-line">{state.requirements.map((r) => <li key={r.title} className="py-3 first:pt-0"><div className="flex flex-wrap items-center justify-between gap-2"><p className="font-medium">{r.title}</p>{documents.some((d) => d.document_type === r.document_type) ? <Badge tone="success">Finns</Badge> : r.is_required ? <Badge tone="danger">Saknas</Badge> : <Badge tone="neutral">Inte obligatorisk</Badge>}</div><p className="text-sm text-muted">{r.description}</p></li>)}</ul>
          </div>}
          {tab === "ansokan" && (draft ? <div className="space-y-4">
            {draft.channel !== "email" && <p className="rounded-xl bg-info-soft px-4 py-3 text-info">{info.municipality} tar emot ansökan via e-tjänst. {info.instructions}</p>}
            <h2 className="font-semibold">{draft.submission_type === "supplementation" ? "Komplettering" : "Ansökan"}, utkast {draft.version}</h2>
            <DraftEditor key={draft.id} caseId={caseId} draftId={draft.id} subject={draft.subject} body={draft.body_text} recipient={draft.recipient_email ?? `${info.municipality}s e-tjänst`} totalSize={formatSize(size)} attachments={attachments.map((a) => ({ id: a.document_id, included: a.included, label: DOCUMENT_LABEL[a.document_type], filename: a.filename, original: a.original_filename, size: formatSize(a.file_size_bytes) }))} />
          </div> : <Empty title={preparing ? "Utkastet skapas när underlaget är komplett" : c.status === "withdrawn" ? "Ansökan är återkallad" : "Ansökan är skickad"}>{preparing ? <ul className="mt-2 list-inside list-disc text-left">{blockers.map((b) => <li key={b}>{b}</li>)}</ul> : "Det skickade mejlet finns i ärendets historik och i kundens inkorg."}</Empty>)}
          {tab === "historik" && <Timeline events={await listEvents(db, { caseId, internal: true })} internal />}
        </section>
      </div>

      {(preparing || c.status === "submitting") && (
        <div className="z-10 flex sm:sticky sm:bottom-3 flex-wrap items-center justify-end gap-3 rounded-2xl border border-line bg-white p-3 shadow-(--shadow-pop)">
          {c.status === "submitting" ? <><p className="mr-auto px-2 font-medium">Svar saknas från utskicket. Kontrollera om det gick fram innan du försöker igen.</p><ReconcileButtons caseId={caseId} /></> : <>
            {blockers.length > 0 ? <p id="blockerat" className="mr-auto flex items-center gap-2 px-2 text-sm"><CircleAlert size={17} className="shrink-0 text-warning" aria-hidden /><span><span className="font-medium">Kan inte skickas än.</span> {blockers[0]}{blockers.length > 1 && ` och ${blockers.length - 1} till`}</span></p> : <p className="mr-auto px-2 text-sm font-medium text-success">Underlaget är komplett</p>}
            <RequestDialog caseId={caseId} property={c.property_designation} suggestions={suggestions} defaultDate={addDays(today(), 7)} disabled={!canTransition(c.status, "customer_action_required", "internal")} />
            <SubmitDialog draftId={draft?.id ?? null} blockers={blockers} channel={draft?.channel ?? (info.method === "email" ? "email" : "e_service")} summary={[["Kommun", info.municipality], ["Mottagare", draft?.recipient_email ?? "E-tjänst"], ["Fastighet", c.property_designation], ["Typ", draft?.submission_type === "supplementation" ? "Komplettering" : "Ny ansökan"], ["Bilagor", `${included.length} st, ${formatSize(size)}`], ["Fullmakt", authorization?.signed_at ? `Simulerad, ${formatDate(authorization.signed_at)}` : "Saknas"]]} />
          </>}
        </div>
      )}
    </>
  );
}
