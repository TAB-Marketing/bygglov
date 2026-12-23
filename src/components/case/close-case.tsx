"use client";

import { Archive, Ban } from "lucide-react";
import { useState } from "react";
import { archiveCase, withdrawCase } from "@/app/actions";
import { Dialog } from "../ui/dialog";
import { button } from "../ui/primitives";
import { useAction } from "../use-action";

export function WithdrawButton({ caseId, submitted, byEmail, municipality }: { caseId: string; submitted: boolean; byEmail: boolean; municipality: string }) {
  const { run, pending } = useAction();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const label = submitted ? "Återkalla ansökan" : "Avsluta ärendet";
  return (
    <>
      <button type="button" className={button("ghost", "sm", "-ml-3 text-danger")} onClick={() => setOpen(true)}><Ban size={15} aria-hidden />{label}</button>
      <Dialog open={open} onClose={() => setOpen(false)} title={`${label}?`}>
        <form onSubmit={(e) => { e.preventDefault(); run(() => withdrawCase(caseId, reason), { success: submitted ? "Ansökan är återkallad" : "Ärendet är avslutat", onDone: () => setOpen(false) }); }}>
          <p>{!submitted ? "Inget har skickats till kommunen. Handlingarna finns kvar för läsning." : byEmail ? `${municipality} får ett mejl om att ansökan återkallas (simulerat).` : `${municipality} tar emot ärenden via e-tjänst. Byggflöde får en uppgift att återkalla ansökan där.`} Öppna uppgifter stängs. Det går inte att ångra.</p>
          <label htmlFor="skal" className="mt-4 block font-medium">Anledning <span className="font-normal text-muted">(valfritt)</span></label>
          <input id="skal" maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} className="field mt-1" />
          <div className="mt-6 flex justify-end gap-2"><button type="button" autoFocus className={button("outline")} onClick={() => setOpen(false)}>Avbryt</button><button disabled={pending} className={button("danger")}>{label}</button></div>
        </form>
      </Dialog>
    </>
  );
}

export function ArchiveButton({ caseId }: { caseId: string }) {
  const { run, pending } = useAction();
  return <button type="button" disabled={pending} className={button("outline", "sm")} onClick={() => run(() => archiveCase(caseId), { success: "Ärendet är arkiverat" })}><Archive size={15} aria-hidden />Arkivera ärendet</button>;
}
