"use client";

import { Plus, Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import { approveInterpretation, dismissEmail, linkEmail } from "@/app/actions";
import { DOCUMENT_LABEL } from "@/domain/labels";
import type { ManualKind } from "@/domain/email-parser";
import { DOCUMENT_TYPES, type DocumentType } from "@/domain/types";
import { button } from "../ui/primitives";
import { useAction } from "../use-action";

const KINDS: [ManualKind, string][] = [
  ["supplementation_request", "Kommunen begär komplettering"], ["deadline_extension", "Kommunen ger en ny tidsfrist"], ["registration", "Ansökan har fått diarienummer"], ["processing_started", "Handläggningen har börjat"],
  ["acknowledgment", "Kommunen bekräftar mottagandet"], ["decision_approved", "Beslut: bygglov beviljat"], ["decision_rejected", "Beslut: avslag eller avvisning"], ["fee_notice", "Avgift eller faktura"], ["information", "Bara information, ärendet ändras inte"],
];
const PASSIVE: string[] = ["information", "fee_notice", "acknowledgment"];
const SUBMIT: Partial<Record<ManualKind, string>> = { decision_approved: "Verifiera: bygglov beviljat", decision_rejected: "Verifiera: avslag", supplementation_request: "Skapa kompletteringen" };

export function InboxActions({ emailId, hasCase, kind: found, number, deadline, items: initial, decisionDate, maxDate, cases, suggested, canApply }: {
  emailId: string; hasCase: boolean; kind: ManualKind | null; number: string | null; deadline: string | null; items: { title: string; type: DocumentType | null }[]; decisionDate: string; maxDate: string;
  cases: { id: string; label: string }[]; suggested: string; canApply: boolean;
}) {
  const { run, pending } = useAction();
  const [search, setSearch] = useState("");
  const matches = cases.filter((item) => item.label.toLowerCase().includes(search.trim().toLowerCase()));
  const [caseId, setCaseId] = useState(suggested);
  const [kind, setKind] = useState<ManualKind | "">(found ?? "");
  const [edited, setEdited] = useState({ number: number ?? "", deadline: deadline ?? "", decided: decisionDate });
  const counter = useRef(initial.length);
  const [items, setItems] = useState(() => (initial.length ? initial : [{ title: "", type: null }]).map((i, key) => ({ key, title: i.title, type: i.type ?? ("" as DocumentType | "") })));
  const change = (key: number, patch: Partial<(typeof items)[number]>) => setItems((all) => all.map((i) => (i.key === key ? { ...i, ...patch } : i)));
  const dismiss = <button type="button" disabled={pending} className={button("ghost")} onClick={() => run(() => dismissEmail(emailId), { success: "Mejlet är avfärdat" })}>Inte relevant</button>;
  if (!hasCase) return (
    <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); run(() => linkEmail(emailId, caseId), { success: "Mejlet är kopplat till ärendet" }); }}>
      <label htmlFor="koppla" className="font-medium">Koppla till ärende</label>
      <input type="search" className="field" placeholder="Företag, kommun, fastighet eller nummer" aria-label="Sök bland inskickade ärenden" value={search} onChange={(e) => { setSearch(e.target.value); setCaseId(""); }} />
      {!matches.length && <p role="status">Ingen träff. Kontrollera uppgifterna eller låt mejlet ligga kvar för utredning.</p>}
      <select id="koppla" required value={caseId} onChange={(e) => setCaseId(e.target.value)} className="field"><option value="">Välj ärende</option>{matches.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select>
      <div className="flex flex-wrap gap-2"><button disabled={pending || !caseId} className={button("primary")}>Koppla mejlet</button>{dismiss}</div>
    </form>
  );
  const decision = kind === "decision_approved" || kind === "decision_rejected";
  const supplement = kind === "supplementation_request";
  const filled = items.filter((i) => i.title.trim());
  const blocked = !canApply && !PASSIVE.includes(kind);
  const send = () => run(() => approveInterpretation(emailId, {
    kind: kind as ManualKind, municipalCaseNumber: edited.number || null, deadline: supplement || kind === "deadline_extension" ? edited.deadline || null : null,
    decisionDate: decision ? edited.decided || null : null, items: supplement ? filled.map((i) => ({ title: i.title, documentType: i.type || null })) : undefined,
  }), { success: decision ? "Beslutet är registrerat" : PASSIVE.includes(kind) ? "Mejlet är sparat i ärendet" : "Ärendet är uppdaterat" });
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); send(); }}>
      <div><label htmlFor="innebar" className="font-medium">Vad innebär mejlet?</label>
        <select id="innebar" required value={kind} onChange={(e) => setKind(e.target.value as ManualKind | "")} className="field mt-1"><option value="">Välj</option>{KINDS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></div>
      {supplement && (
        <fieldset className="space-y-2">
          <legend className="mb-1 font-medium">Vad vill kommunen ha?</legend>
          {items.map((i, n) => (
            <div key={i.key} className="flex flex-wrap items-center gap-2 rounded-xl bg-canvas p-3">
              <input aria-label={`Punkt ${n + 1}`} value={i.title} maxLength={200} onChange={(e) => change(i.key, { title: e.target.value })} className="field min-w-0 basis-60 grow" />
              <select aria-label={`Handling för punkt ${n + 1}`} value={i.type} onChange={(e) => change(i.key, { type: e.target.value as DocumentType | "" })} className="field w-auto"><option value="">Svar i text</option>{DOCUMENT_TYPES.filter((t) => t !== "municipal_decision" && t !== "municipal_correspondence").map((t) => <option key={t} value={t}>{DOCUMENT_LABEL[t]}</option>)}</select>
              {items.length > 1 && <button type="button" className={button("ghost", "icon")} onClick={() => setItems((all) => all.filter((x) => x.key !== i.key))} aria-label={`Ta bort punkt ${n + 1}`}><Trash2 size={17} aria-hidden /></button>}
            </div>
          ))}
          <button type="button" className={button("ghost", "sm")} onClick={() => setItems((all) => [...all, { key: counter.current++ + 1, title: "", type: "" }])}><Plus size={15} aria-hidden />Lägg till punkt</button>
        </fieldset>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        {kind !== "information" && <div><label htmlFor="dnr" className="font-medium">Diarienummer</label><input id="dnr" required={kind === "registration"} value={edited.number} maxLength={40} onChange={(e) => setEdited({ ...edited, number: e.target.value })} className="field mt-1" /></div>}
        {(supplement || kind === "deadline_extension") && <div><label htmlFor="mejlfrist" className="font-medium">Tidsfrist</label><input id="mejlfrist" type="date" required={!supplement} value={edited.deadline} onChange={(e) => setEdited({ ...edited, deadline: e.target.value })} className="field mt-1" /></div>}
        {decision && <div><label htmlFor="beslutsdatum" className="font-medium">Beslutsdatum</label><input id="beslutsdatum" type="date" required max={maxDate} value={edited.decided} onChange={(e) => setEdited({ ...edited, decided: e.target.value })} className="field mt-1" /></div>}
      </div>
      {decision && <p className="text-sm">Kontrollera beslutet mot kommunens handling innan du bekräftar. Kunden får besked direkt.</p>}
      {blocked && <p className="text-sm font-medium text-danger">Ärendet är inte hos kommunen just nu. Bara information, bekräftelser och avgifter kan sparas.</p>}
      <div className="flex flex-wrap gap-2"><button disabled={pending || !kind || blocked || (supplement && filled.length === 0)} className={button("primary")}>{(kind && SUBMIT[kind]) || "Godkänn tolkningen"}</button>{dismiss}</div>
    </form>
  );
}
