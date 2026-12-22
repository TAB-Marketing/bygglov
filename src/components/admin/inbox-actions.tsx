"use client";

import { useState } from "react";
import { approveInterpretation, dismissEmail, linkEmail } from "@/app/actions";
import { button } from "../ui/primitives";
import { useAction } from "../use-action";

export function InboxActions({ emailId, hasCase, decision, number, deadline, cases, suggested, canApply }: {
  emailId: string; hasCase: boolean; decision: "approved" | "rejected" | null; number: string | null; deadline: string | null; cases: { id: string; label: string }[]; suggested: string; canApply: boolean;
}) {
  const { run, pending } = useAction();
  const [caseId, setCaseId] = useState(suggested);
  const [edited, setEdited] = useState({ number: number ?? "", deadline: deadline ?? "" });
  const dismiss = <button type="button" disabled={pending} className={button("ghost")} onClick={() => run(() => dismissEmail(emailId), { success: "Mejlet är avfärdat" })}>Inte relevant</button>;
  if (!hasCase) return (
    <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); run(() => linkEmail(emailId, caseId), { success: "Mejlet är kopplat till ärendet" }); }}>
      <label htmlFor="koppla" className="font-medium">Koppla till ärende</label>
      <select id="koppla" required value={caseId} onChange={(e) => setCaseId(e.target.value)} className="field"><option value="">Välj ärende</option>{cases.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select>
      <div className="flex flex-wrap gap-2"><button disabled={pending || !caseId} className={button("primary")}>Koppla mejlet</button>{dismiss}</div>
    </form>
  );
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); run(() => approveInterpretation(emailId, { municipalCaseNumber: edited.number || null, deadline: edited.deadline || null }), { success: decision ? "Beslutet är registrerat" : "Ärendet är uppdaterat" }); }}>
      <div className="grid gap-4 sm:grid-cols-2">
        <div><label htmlFor="dnr" className="font-medium">Diarienummer</label><input id="dnr" value={edited.number} maxLength={40} onChange={(e) => setEdited({ ...edited, number: e.target.value })} className="field mt-1" /></div>
        {!decision && <div><label htmlFor="mejlfrist" className="font-medium">Tidsfrist</label><input id="mejlfrist" type="date" value={edited.deadline} onChange={(e) => setEdited({ ...edited, deadline: e.target.value })} className="field mt-1" /></div>}
      </div>
      {decision && <p className="text-sm">Kontrollera beslutet mot kommunens handling innan du bekräftar. Kunden får besked direkt.</p>}
      {!canApply && <p className="text-sm font-medium text-danger">Ärendet är inte hos kommunen just nu, så mejlet kan inte registreras.</p>}
      <div className="flex flex-wrap gap-2"><button disabled={pending || !canApply} className={button("primary")}>{decision === "approved" ? "Verifiera: bygglov beviljat" : decision === "rejected" ? "Verifiera: avslag" : "Godkänn tolkningen"}</button>{dismiss}</div>
    </form>
  );
}
