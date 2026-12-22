"use client";

import { Ban, Check, Download, MessageSquarePlus, Pencil, Plus, Send, Trash2, UserCheck, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { addInternalNote, approveAndSend, assignReviewer, overrideResult, reconcileSubmission, registerManualSubmission, requestFromCustomer, saveDraft, setAttachmentIncluded } from "@/app/actions";
import { DOCUMENT_LABEL } from "@/domain/labels";
import { DOCUMENT_TYPES, type DocumentType, type Priority } from "@/domain/types";
import { Dialog } from "../ui/dialog";
import { button } from "../ui/primitives";
import { useAction } from "../use-action";

export function AssignButton({ caseId }: { caseId: string }) {
  const { run, pending } = useAction();
  return <button type="button" disabled={pending} className={button("outline", "sm")} onClick={() => run(() => assignReviewer(caseId), { success: "Du är nu granskare" })}><UserCheck size={15} aria-hidden />Ta granskningen</button>;
}

export function NoteForm({ caseId }: { caseId: string }) {
  const { run, pending } = useAction();
  const [note, setNote] = useState("");
  return (
    <form onSubmit={(e) => { e.preventDefault(); run(() => addInternalNote(caseId, note), { success: "Anteckningen är sparad", onDone: () => setNote("") }); }}>
      <label htmlFor="anteckning" className="text-sm font-medium">Intern anteckning <span className="font-normal text-muted">(syns inte för kunden)</span></label>
      <textarea id="anteckning" value={note} onChange={(e) => setNote(e.target.value)} rows={3} maxLength={2000} className="field mt-1.5" />
      <button disabled={pending || !note.trim()} className={button("outline", "sm", "mt-2")}>Spara anteckning</button>
    </form>
  );
}

export function OverrideControls({ id, overridden, passed }: { id: string; overridden: boolean; passed: boolean }) {
  const { run, pending } = useAction();
  const [choice, setChoice] = useState<"passed" | "failed" | "not_applicable" | null>(null);
  const [reason, setReason] = useState("");
  const LABEL = { passed: "Godkänn", failed: "Underkänn", not_applicable: "Ej tillämplig" };
  if (overridden) return <button type="button" disabled={pending} className={button("ghost", "sm", "-ml-3")} onClick={() => run(() => overrideResult(id, null, ""), { success: "Ändringen är borttagen" })}>Återställ ursprunglig bedömning</button>;
  if (!choice) return (
    <div className="flex flex-wrap gap-1.5 pt-1">
      {!passed && <button type="button" className={button("outline", "sm")} onClick={() => setChoice("passed")}><Check size={15} aria-hidden />Godkänn</button>}
      {passed && <button type="button" className={button("outline", "sm")} onClick={() => setChoice("failed")}><X size={15} aria-hidden />Underkänn</button>}
      <button type="button" className={button("outline", "sm")} onClick={() => setChoice("not_applicable")}><Ban size={15} aria-hidden />Ej tillämplig</button>
    </div>
  );
  return (
    <form className="rounded-xl bg-canvas p-3" onSubmit={(e) => { e.preventDefault(); run(() => overrideResult(id, choice, reason), { success: "Bedömningen är ändrad", onDone: () => { setChoice(null); setReason(""); } }); }}>
      <label className="text-sm font-medium" htmlFor={`skal-${id}`}>Varför? ({LABEL[choice].toLowerCase()})</label>
      <input id={`skal-${id}`} autoFocus required minLength={5} value={reason} onChange={(e) => setReason(e.target.value)} className="field mt-1" />
      <div className="mt-2 flex gap-1.5"><button disabled={pending} className={button("dark", "sm")}>{LABEL[choice]}</button><button type="button" className={button("ghost", "sm")} onClick={() => setChoice(null)}>Avbryt</button></div>
    </form>
  );
}

export type AttachmentView = { id: string; included: boolean; label: string; filename: string; original: string; size: string };

/** Sparar automatiskt medan man skriver och direkt när fältet lämnas. */
export function DraftEditor({ draftId, subject: s0, body: b0, attachments, totalSize, recipient, caseId }: { draftId: string; subject: string; body: string; attachments: AttachmentView[]; totalSize: string; recipient: string; caseId: string }) {
  const { run, pending } = useAction();
  const [subject, setSubject] = useState(s0);
  const [body, setBody] = useState(b0);
  const [state, setState] = useState<"saved" | "dirty" | "saving" | "error">("saved");
  const saved = useRef({ subject: s0, body: b0 });
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const save = async (next: { subject: string; body: string }) => {
    clearTimeout(timer.current);
    if (next.subject === saved.current.subject && next.body === saved.current.body) return true;
    setState("saving");
    const result = await saveDraft(draftId, next).catch(() => null);
    if (result?.ok) { saved.current = next; setState("saved"); return true; }
    setState("error");
    toast.error(result ? result.error : "Utkastet kunde inte sparas. Kontrollera anslutningen.");
    return false;
  };
  const edit = (next: { subject: string; body: string }) => {
    setSubject(next.subject); setBody(next.body); setState("dirty");
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void save(next), 900);
  };
  useEffect(() => () => clearTimeout(timer.current), []);
  // Servern kan ha ändrat bilagelistan i brevet. Hämta in det om inget osparat finns här.
  const [seen, setSeen] = useState(b0);
  if (b0 !== seen) { setSeen(b0); if (state === "saved") setBody(b0); }
  useEffect(() => { if (state === "saved") saved.current = { subject, body }; }, [state, subject, body]);

  const toggle = (a: AttachmentView) => run(async () => {
    if (!await save({ subject, body })) return { ok: false as const, error: "Spara utkastet först.", code: "UNSAVED" };
    return setAttachmentIncluded(draftId, a.id, !a.included);
  }, { success: (r) => r.letterUpdated ? "Bilagan och listan i brevet är ändrade" : "Bilagan är ändrad. Listan i brevet är omskriven för hand, så uppdatera den själv." });

  return (
    <div className="space-y-4">
      <p className="text-sm"><span className="text-muted">Till </span><span className="font-medium">{recipient}</span></p>
      <div><label htmlFor="amne" className="text-sm font-medium">Ämne</label><input id="amne" value={subject} maxLength={300} onChange={(e) => edit({ subject: e.target.value, body })} onBlur={() => void save({ subject, body })} className="field mt-1" /></div>
      <div>
        <div className="flex justify-between"><label htmlFor="meddelande" className="text-sm font-medium">Meddelande</label><span role="status" className="text-sm text-muted">{{ saved: "Sparat", dirty: "Ändrat", saving: "Sparar…", error: "Inte sparat" }[state]}</span></div>
        <textarea id="meddelande" value={body} rows={16} onChange={(e) => edit({ subject, body: e.target.value })} onBlur={() => void save({ subject, body })} className="field mt-1 text-[0.9375rem]" />
      </div>
      <section>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">Bilagor <span className="font-normal text-muted">{attachments.filter((a) => a.included).length} st, {totalSize}</span></h3><a href={`/api/cases/${caseId}/package`} className={button("outline", "sm")}><Download size={15} aria-hidden />Dokumentpaket (ZIP)</a></div>
        <ul className="divide-y divide-line rounded-xl border border-line">
          {attachments.map((a) => <li key={a.id}><label className="flex cursor-pointer items-start gap-3 px-3.5 py-2.5"><input type="checkbox" checked={a.included} disabled={pending} onChange={() => toggle(a)} className="mt-1 size-4 accent-pine-800" /><span className="min-w-0"><span className="block font-medium">{a.included ? a.filename : a.label}</span><span className="block text-sm text-muted">{a.included ? a.original : "Skickas inte med"}, {a.size}</span></span></label></li>)}
        </ul>
      </section>
    </div>
  );
}

export function RequestDialog({ caseId, suggestions, property, disabled, defaultDate }: { caseId: string; suggestions: { title: string; type: DocumentType | null }[]; property: string; disabled: boolean; defaultDate: string }) {
  const { run, pending } = useAction();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<{ key: number; title: string; type: DocumentType | "" }[]>([]);
  const [dueDate, setDueDate] = useState(defaultDate);
  const [priority, setPriority] = useState<Priority>("high");
  const [custom, setCustom] = useState<string | null>(null);
  const counter = useRef(0);
  const filled = items.filter((i) => i.title.trim());
  const generated = `Hej,\n\nVi behöver komplettera underlaget för ${property} innan ansökan kan skickas vidare.\n\nLadda upp följande:\n\n${filled.map((i, n) => `${n + 1}. ${i.title.trim()}`).join("\n")}\n\nMed vänliga hälsningar\nByggflöde`;
  const start = () => { setItems((suggestions.length ? suggestions : [{ title: "", type: null }]).map((s) => ({ key: counter.current++, title: s.title, type: s.type ?? "" }))); setCustom(null); setOpen(true); };
  const change = (key: number, patch: Partial<(typeof items)[number]>) => setItems((all) => all.map((i) => (i.key === key ? { ...i, ...patch } : i)));
  return (
    <>
      <button type="button" disabled={disabled} onClick={start} className={button("outline")}><MessageSquarePlus size={17} aria-hidden />Begär komplettering</button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Begär komplettering av kund">
        <form onSubmit={(e) => { e.preventDefault(); run(() => requestFromCustomer(caseId, { items: filled.map((i) => ({ title: i.title, documentType: i.type || null })), message: custom ?? generated, dueDate: dueDate || null, priority }), { success: "Kunden har fått begäran", onDone: () => setOpen(false) }); }} className="space-y-5">
          <fieldset className="space-y-3">
            <legend className="mb-1 font-medium">Vad behöver kunden göra?</legend>
            {items.map((i, n) => (
              <div key={i.key} className="rounded-xl bg-canvas p-3">
                <div className="flex items-start gap-2"><textarea rows={2} aria-label={`Punkt ${n + 1}`} value={i.title} maxLength={200} onChange={(e) => change(i.key, { title: e.target.value })} className="field" />{items.length > 1 && <button type="button" className={button("ghost", "icon")} onClick={() => setItems((all) => all.filter((x) => x.key !== i.key))} aria-label={`Ta bort punkt ${n + 1}`}><Trash2 size={17} aria-hidden /></button>}</div>
                <select aria-label={`Handling för punkt ${n + 1}`} value={i.type} onChange={(e) => change(i.key, { type: e.target.value as DocumentType | "" })} className="field mt-2"><option value="">Ingen handling, kunden markerar som klar</option>{DOCUMENT_TYPES.filter((t) => t !== "power_of_attorney" && t !== "municipal_decision").map((t) => <option key={t} value={t}>{DOCUMENT_LABEL[t]}</option>)}</select>
              </div>
            ))}
            <button type="button" className={button("ghost", "sm")} onClick={() => setItems((all) => [...all, { key: counter.current++, title: "", type: "" }])}><Plus size={15} aria-hidden />Lägg till punkt</button>
          </fieldset>
          <div className="grid gap-4 sm:grid-cols-2">
            <div><label htmlFor="frist" className="font-medium">Önskat datum</label><input id="frist" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className="field mt-1" /></div>
            <div><label htmlFor="prio" className="font-medium">Prioritet</label><select id="prio" value={priority} onChange={(e) => setPriority(e.target.value as Priority)} className="field mt-1"><option value="normal">Normal</option><option value="high">Hög</option><option value="urgent">Brådskande</option></select></div>
          </div>
          <div><label htmlFor="kundmejl" className="font-medium">Meddelande till kunden</label><textarea id="kundmejl" rows={9} value={custom ?? generated} onChange={(e) => setCustom(e.target.value)} className="field mt-1" /></div>
          <div className="flex justify-end gap-2"><button type="button" className={button("outline")} onClick={() => setOpen(false)}>Avbryt</button><button disabled={pending || filled.length === 0} className={button("primary")}>Skicka begäran</button></div>
        </form>
      </Dialog>
    </>
  );
}

export function SubmitDialog({ draftId, blockers, summary, channel }: { draftId: string | null; blockers: string[]; summary: [string, string][]; channel: string }) {
  const { run, pending } = useAction();
  const [open, setOpen] = useState(false);
  const [fail, setFail] = useState(false);
  const [receipt, setReceipt] = useState("");
  const email = channel === "email";
  const confirm = () => email
    ? run(() => approveAndSend(draftId!, fail), { onDone: (r) => { setOpen(false); setFail(false); if (r.outcome === "sent") toast.success("Ansökan är skickad (simulerat)"); else if (r.outcome === "duplicate") toast.info("Ansökan var redan skickad. Inget nytt mejl skapades."); else toast.error(`Ansökan är inte skickad. ${r.error}`); } })
    : run(() => registerManualSubmission(draftId!, receipt), { success: "Inskicket är registrerat", onDone: () => setOpen(false) });
  return (
    <>
      <button type="button" disabled={blockers.length > 0 || !draftId} aria-describedby={blockers.length ? "blockerat" : undefined} onClick={() => setOpen(true)} className={button("primary")}><Send size={17} aria-hidden />{email ? "Godkänn & skicka till kommun" : "Registrera inskick via e-tjänst"}</button>
      <Dialog open={open} onClose={() => setOpen(false)} title={email ? "Skicka ansökan?" : "Registrera inskick"}>
        <dl className="divide-y divide-line rounded-xl bg-canvas px-4">{summary.map(([k, v]) => <div key={k} className="flex justify-between gap-4 py-2.5"><dt className="text-muted">{k}</dt><dd className="text-right font-medium">{v}</dd></div>)}</dl>
        {email ? <>
          <p className="mt-4">Utskicket är simulerat. Mejlet sparas i utkorgen och inget skickas till kommunen.</p>
          <label className="mt-3 flex min-h-11 items-center gap-2.5 text-sm"><input type="checkbox" checked={fail} onChange={(e) => setFail(e.target.checked)} className="size-4 accent-pine-800" />Simulera att utskicket misslyckas</label>
        </> : <div className="mt-4"><p>Lämna in dokumentpaketet i kommunens e-tjänst själv. Ange sedan kvittensnumret.</p><label htmlFor="kvittens" className="mt-4 block font-medium">Kvittensnummer</label><input id="kvittens" autoFocus value={receipt} onChange={(e) => setReceipt(e.target.value)} className="field mt-1" /></div>}
        <div className="mt-6 flex flex-wrap justify-end gap-2"><button type="button" className={button("outline")} onClick={() => setOpen(false)}>Avbryt</button><button type="button" disabled={pending || (!email && receipt.trim().length < 3)} onClick={confirm} className={button("primary")}>{pending ? "Skickar…" : email ? "Bekräfta simulerat inskick" : "Registrera inskick"}</button></div>
      </Dialog>
    </>
  );
}

export function ReconcileButtons({ caseId }: { caseId: string }) {
  const { run, pending } = useAction();
  return <div className="flex flex-wrap gap-2"><button type="button" disabled={pending} className={button("outline")} onClick={() => run(() => reconcileSubmission(caseId, false), { success: "Ärendet är redo för ett nytt försök" })}>Det gick inte fram</button><button type="button" disabled={pending} className={button("primary")} onClick={() => run(() => reconcileSubmission(caseId, true), { success: "Inskicket är bekräftat" })}><Pencil size={16} aria-hidden />Det gick fram</button></div>;
}
