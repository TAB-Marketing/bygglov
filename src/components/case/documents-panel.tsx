"use client";

import clsx from "clsx";
import { CloudUpload, Download, Eye, FileText, History, RefreshCw, Sparkles, Trash2, Upload } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState, type ChangeEvent, type DragEvent } from "react";
import { toast } from "sonner";
import { changeDocumentType, deleteDocument, uploadExample, uploadMissingExamples } from "@/app/actions";
import { DOCUMENT_LABEL, REVIEW_STATUS } from "@/domain/labels";
import { DOCUMENT_TYPES, type DocumentType } from "@/domain/types";
import { CompleteTask } from "./complete-task";
import { DocumentViewer } from "../document-viewer";
import { Dialog } from "../ui/dialog";
import { Badge, button } from "../ui/primitives";
import { useAction } from "../use-action";

export type DocView = { id: string; groupId: string; type: DocumentType; name: string; mimeType: string; size: string; version: number; isCurrent: boolean; uploaded: string; by: string; review: string; locked: boolean };
export type RequirementView = { type: DocumentType; title: string; description: string; required: boolean };
export type TaskUpload = { id: string; title: string; type: DocumentType | null; source: string | null; deadline: string | null };
type Upload = { key: string; name: string; progress: number; error?: string; retry: () => void };
type Target = { type?: DocumentType; replaces?: string; taskId?: string };

export function DocumentsPanel({ caseId, documents, requirements, tasks, canEdit, lockedReason, demo, maxSizeMb }: {
  caseId: string; documents: DocView[]; requirements: RequirementView[]; tasks: TaskUpload[]; canEdit: boolean; lockedReason: string | null; demo: boolean; maxSizeMb: number;
}) {
  const router = useRouter();
  const { run, pending } = useAction();
  const picker = useRef<HTMLInputElement>(null);
  const target = useRef<Target>({});
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [dragging, setDragging] = useState(false);
  const [viewing, setViewing] = useState<DocView | null>(null);
  const [removing, setRemoving] = useState<DocView | null>(null);
  const [versions, setVersions] = useState<string | null>(null);

  const batch = useRef({ active: 0, changed: false });
  const send = (file: File, to: Target) => {
    const key = crypto.randomUUID();
    const patch = (change: Partial<Upload>) => setUploads((all) => all.map((u) => (u.key === key ? { ...u, ...change } : u)));
    const remove = () => setUploads((all) => all.filter((u) => u.key !== key));
    setUploads((all) => [...all, { key, name: file.name, progress: 0, retry: () => { remove(); send(file, to); } }]);
    if (file.size > maxSizeMb * 1_000_000) { patch({ error: `Filen är större än ${maxSizeMb} MB.` }); return; }
    const form = new FormData();
    form.set("file", file);
    for (const [k, v] of Object.entries(to)) if (v) form.set(k, v);
    // XMLHttpRequest, eftersom fetch inte rapporterar hur mycket som har skickats.
    const request = new XMLHttpRequest();
    request.open("POST", `/api/cases/${caseId}/documents`);
    request.responseType = "json";
    request.upload.onprogress = (e) => patch({ progress: Math.round((e.loaded / e.total) * 100) });
    request.onerror = () => patch({ error: "Uppladdningen avbröts. Kontrollera anslutningen." });
    request.onload = () => {
      const body = request.response as { success: true; data: { type: DocumentType } } | { success: false; error: { message: string } } | null;
      if (body?.success) { remove(); toast.success(`${file.name} är uppladdad som ${DOCUMENT_LABEL[body.data.type].toLowerCase()}`); batch.current.changed = true; }
      else patch({ error: body?.error.message ?? "Uppladdningen misslyckades." });
    };
    batch.current.active++;
    request.onloadend = () => {
      if (--batch.current.active === 0 && batch.current.changed) {
        batch.current.changed = false;
        router.refresh();
      }
    };
    request.send(form);
  };
  const pick = (to: Target) => { target.current = to; if (picker.current) { picker.current.multiple = !to.replaces && !to.taskId && !to.type; picker.current.click(); } };
  const onPick = (e: ChangeEvent<HTMLInputElement>) => { for (const f of e.target.files ?? []) send(f, target.current); e.target.value = ""; };
  const onDrop = (e: DragEvent) => { e.preventDefault(); setDragging(false); for (const f of e.dataTransfer.files) send(f, {}); };
  const example = (type: DocumentType, o: { flawed?: boolean; replaces?: string; taskId?: string } = {}) => run(() => uploadExample({ caseId, type, ...o }), { success: "Exempelhandlingen är tillagd" });

  const current = documents.filter((d) => d.isCurrent);
  const missing = requirements.filter((r) => !current.some((d) => d.type === r.type));
  const missingRequired = missing.filter((r) => r.required);

  return (
    <div className="space-y-4">
      {lockedReason && <p className="card bg-info-soft px-5 py-4">{lockedReason}</p>}
      <input ref={picker} type="file" accept=".pdf,.png,.jpg,.jpeg" onChange={onPick} className="hidden" aria-label="Välj fil" />

      {tasks.length > 0 && (
        <section id="uppgifter" className="card border-l-4 border-danger p-5">
          <h2 className="mb-3 text-[1.0625rem] font-semibold">{tasks.length === 1 ? "En sak behöver kompletteras" : `${tasks.length} saker behöver kompletteras`}</h2>
          <ul className="divide-y divide-line">
            {tasks.map((t) => (
              <li key={t.id} className="flex flex-wrap items-center gap-3 py-3 first:pt-0 last:pb-0">
                <div className="min-w-0 basis-60 grow"><p className="font-medium">{t.title}</p><p className="text-sm text-muted">{t.source === "municipality" ? "Begärt av kommunen" : "Begärt av Byggflöde"}{t.deadline && `, senast ${t.deadline}`}</p></div>
                {canEdit && <div className="flex flex-wrap gap-2">
                  <CompleteTask id={t.id} title={t.title} needsDocument={Boolean(t.type)} quiet />
                  {demo && t.type && <button type="button" disabled={pending} className={button("ghost", "sm")} onClick={() => example(t.type!, { taskId: t.id, replaces: current.find((d) => d.type === t.type && !d.locked)?.id })}><Sparkles size={15} aria-hidden />Använd exempel</button>}
                  <button type="button" className={button("dark", "sm")} onClick={() => pick({ taskId: t.id, type: t.type ?? undefined, replaces: t.type ? current.find((d) => d.type === t.type && !d.locked)?.id : undefined })}><Upload size={15} aria-hidden />Ladda upp</button>
                </div>}
              </li>
            ))}
          </ul>
        </section>
      )}

      {demo && canEdit && missingRequired.length > 0 && (
        <div className="card flex flex-wrap items-center justify-between gap-3 p-4">
          <div className="basis-56 grow"><p className="font-semibold">Prova utan egna filer</p>
            <p className="text-sm text-muted">Vi fyller bara i de obligatoriska handlingar som saknas.</p></div>
          <button type="button" disabled={pending} className={button("dark")}
            onClick={() => run(() => uploadMissingExamples(caseId), { success: "Exempelhandlingarna är tillagda" })}>
            <Sparkles size={15} aria-hidden />{pending ? "Lägger till…" : "Lägg till alla som exempel"}
          </button>
        </div>
      )}
      {canEdit && (
        <div onDragOver={(e) => { e.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)} onDrop={onDrop}
          className={clsx("card flex flex-wrap items-center gap-4 border-2 border-dashed p-5 transition-colors", dragging ? "border-pine-700 bg-pine-100" : "border-[#b9c5c1]")}>
          <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-pine-100 text-pine-800"><CloudUpload size={24} strokeWidth={1.8} aria-hidden /></span>
          <div className="min-w-0 basis-52 grow"><p className="font-semibold">Dra hit dina handlingar</p><p className="text-sm text-muted">PDF, PNG eller JPG, högst {maxSizeMb} MB per fil. Typen känns igen från filnamnet.</p></div>
          {demo && <a href={`/api/cases/${caseId}/demo-files`} download className={button("outline")} title="Ritningar och handlingar för det här ärendet, i en ZIP-fil"><Download size={17} aria-hidden />Hämta demofiler</a>}
          <button type="button" className={button("primary")} onClick={() => pick({})}><Upload size={17} aria-hidden />Välj filer</button>
        </div>
      )}
      {uploads.length > 0 && (
        <ul className="card space-y-3 p-5" aria-live="polite">
          {uploads.map((u) => (
            <li key={u.key}>
              <div className="flex flex-wrap items-center justify-between gap-2"><span className="min-w-0 truncate font-medium">{u.name}</span>
                {u.error ? <span className="flex gap-1"><button type="button" className={button("outline", "sm")} onClick={u.retry}>Försök igen</button><button type="button" className={button("ghost", "sm")} onClick={() => setUploads((all) => all.filter((x) => x.key !== u.key))}>Ta bort</button></span> : <span className="text-sm tabular-nums">{u.progress < 100 ? `${u.progress} %` : "Kontrollerar filen…"}</span>}
              </div>
              {u.error ? <p className="text-sm font-medium text-danger">{u.error}</p> : <progress className="mt-1 h-1.5 w-full accent-pine-700" max={100} value={u.progress} aria-label={`Laddar upp ${u.name}`} />}
            </li>
          ))}
        </ul>
      )}

      {missing.length > 0 && !lockedReason && (
        <section className="card p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-[1.0625rem] font-semibold">{missingRequired.length > 0 ? `Saknas (${missingRequired.length})` : "Kan läggas till"}</h2>
          </div>
          <ul className="divide-y divide-line">
            {missing.map((r) => (
              <li key={r.type} className="flex flex-wrap items-center gap-3 py-3 first:pt-0 last:pb-0">
                <div className="min-w-0 basis-60 grow"><p className="font-medium">{r.title}{!r.required && <span className="font-normal text-muted"> (inte obligatorisk)</span>}</p><p className="text-sm text-muted">{r.description}</p></div>
                {canEdit && <div className="flex flex-wrap gap-2">
                  {demo && <details>
                    <summary className="cursor-pointer rounded-lg px-3 py-2 text-sm text-muted">Demoalternativ</summary>
                    {r.type === "site_plan" && <button type="button" disabled={pending} className={button("ghost", "sm")} onClick={() => example(r.type, { flawed: true })}>Exempel med fel</button>}
                    <button type="button" disabled={pending} className={button("ghost", "sm")} onClick={() => example(r.type)}><Sparkles size={15} aria-hidden />Exempel</button>
                  </details>}
                  <button type="button" className={button("outline", "sm")} onClick={() => pick({ type: r.type })}><Upload size={15} aria-hidden />Ladda upp</button>
                </div>}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="card p-5">
        <h2 className="mb-3 text-[1.0625rem] font-semibold">Uppladdade handlingar ({current.length})</h2>
        {current.length === 0 && <p className="text-muted">Inga handlingar är uppladdade ännu.</p>}
        <ul className="divide-y divide-line">
          {current.map((d) => {
            const older = documents.filter((x) => x.groupId === d.groupId && !x.isCurrent);
            const editable = canEdit && !d.locked;
            return (
              <li key={d.groupId} className="py-3.5 first:pt-0 last:pb-0">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                  <FileText size={22} strokeWidth={1.6} className="shrink-0 text-pine-700" aria-hidden />
                  <div className="min-w-0 basis-56 grow">
                    <button type="button" onClick={() => setViewing(d)} className="text-left font-medium underline-offset-4 hover:underline">{DOCUMENT_LABEL[d.type]}</button>
                    <p className="text-sm text-muted">{d.name} · {d.size} · version {d.version}</p><p className="text-sm text-muted">{d.uploaded}, {d.by}</p>
                  </div>
                  <Badge tone={REVIEW_STATUS[d.review]!.tone}>{REVIEW_STATUS[d.review]!.label}</Badge>
                  <div className="flex items-center">
                    {editable && <select aria-label={`Dokumenttyp för ${d.name}`} value={d.type} disabled={pending} onChange={(e) => run(() => changeDocumentType(d.id, e.target.value as DocumentType), { success: "Dokumenttypen är ändrad" })} className="field mr-1 min-h-9 w-44 rounded-full py-1 text-sm">
                      {DOCUMENT_TYPES.filter((t) => t !== "power_of_attorney" && t !== "municipal_decision").map((t) => <option key={t} value={t}>{DOCUMENT_LABEL[t]}</option>)}
                    </select>}
                    <button type="button" className={button("ghost", "icon")} onClick={() => setViewing(d)} aria-label={`Visa ${DOCUMENT_LABEL[d.type]}`} title="Visa"><Eye size={18} aria-hidden /></button>
                    {editable && <button type="button" className={button("ghost", "icon")} onClick={() => pick({ replaces: d.id })} aria-label={`Ersätt ${DOCUMENT_LABEL[d.type]} med ny version`} title="Ersätt med ny version"><RefreshCw size={18} aria-hidden /></button>}
                    {older.length > 0 && <button type="button" className={button("ghost", "icon")} aria-expanded={versions === d.groupId} onClick={() => setVersions(versions === d.groupId ? null : d.groupId)} aria-label={`Äldre versioner av ${DOCUMENT_LABEL[d.type]}`} title="Äldre versioner"><History size={18} aria-hidden /></button>}
                    {editable && <button type="button" className={button("ghost", "icon")} onClick={() => setRemoving(d)} aria-label={`Ta bort ${DOCUMENT_LABEL[d.type]}`} title="Ta bort"><Trash2 size={18} aria-hidden /></button>}
                  </div>
                </div>
                {demo && editable && (d.review === "failed" || d.review === "manual_review") && <p className="mt-2 ml-9"><button type="button" disabled={pending} className={button("outline", "sm")} onClick={() => example(d.type, { replaces: d.id })}><Sparkles size={15} aria-hidden />Ersätt med rättad exempelritning</button></p>}
                {versions === d.groupId && <ul className="mt-3 ml-9 space-y-1 rounded-xl bg-canvas p-3 text-sm">{older.map((v) => <li key={v.id}><button type="button" onClick={() => setViewing(v)} className="font-medium underline underline-offset-4">Version {v.version}</button> <span className="text-muted">{v.name}, {v.uploaded}</span></li>)}</ul>}
              </li>
            );
          })}
        </ul>
      </section>

      <Dialog wide open={viewing !== null} onClose={() => setViewing(null)} title={viewing ? `${DOCUMENT_LABEL[viewing.type]}, version ${viewing.version}` : ""}>
        {viewing && <div className="h-[70dvh]"><DocumentViewer id={viewing.id} name={viewing.name} mimeType={viewing.mimeType} /></div>}
      </Dialog>
      <Dialog open={removing !== null} onClose={() => setRemoving(null)} title="Ta bort handlingen?">
        <p>{removing?.name} och alla dess versioner tas bort från ärendet.</p>
        <div className="mt-6 flex justify-end gap-2"><button type="button" autoFocus className={button("outline")} onClick={() => setRemoving(null)}>Avbryt</button><button type="button" disabled={pending} className={button("danger")} onClick={() => run(() => deleteDocument(removing!.id), { success: "Handlingen är borttagen", onDone: () => setRemoving(null) })}>Ta bort</button></div>
      </Dialog>
    </div>
  );
}
