"use client";

import { Check } from "lucide-react";
import { useState } from "react";
import { updateTask } from "@/app/actions";
import { Dialog } from "../ui/dialog";
import { button } from "../ui/primitives";
import { useAction } from "../use-action";

/** Allt som begärs går inte att besvara med en fil. Svaret hamnar i tidslinjen där granskaren läser det. */
export function CompleteTask({ id, title, needsDocument, quiet }: { id: string; title: string; needsDocument: boolean; quiet?: boolean }) {
  const { run, pending } = useAction();
  const [open, setOpen] = useState(false);
  const [comment, setComment] = useState("");
  return (
    <>
      <button type="button" className={button(quiet ? "ghost" : "dark", "sm")} onClick={() => setOpen(true)} aria-label={`Markera som klar: ${title}`}><Check size={15} aria-hidden />Markera som klar</button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Markera som klar?">
        <form onSubmit={(e) => { e.preventDefault(); run(() => updateTask(id, { status: "completed", comment }), { success: "Uppgiften är klar", onDone: () => setOpen(false) }); }}>
          <p className="font-medium">{title}</p>
          {needsDocument && <p className="mt-2 text-muted">Ingen ny handling laddas upp. Välj det här om handlingen redan är ersatt eller om du svarar i text.</p>}
          <label htmlFor={`svar-${id}`} className="mt-4 block font-medium">Svar till Byggflöde <span className="font-normal text-muted">(valfritt)</span></label>
          <textarea id={`svar-${id}`} rows={4} maxLength={1000} value={comment} onChange={(e) => setComment(e.target.value)} className="field mt-1" />
          <div className="mt-6 flex justify-end gap-2"><button type="button" className={button("outline")} onClick={() => setOpen(false)}>Avbryt</button><button disabled={pending} className={button("primary")}>Markera som klar</button></div>
        </form>
      </Dialog>
    </>
  );
}
