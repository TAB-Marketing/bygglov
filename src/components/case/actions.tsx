"use client";

import { FileSearch, PenLine, Send } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { openSigningAsCustomer, requestAuthorization, revokeAuthorization, startPreflight } from "@/app/actions";
import { Dialog } from "../ui/dialog";
import { button } from "../ui/primitives";
import { useAction } from "../use-action";

export function PreflightButton({ caseId, again, disabled }: { caseId: string; again: boolean; disabled?: boolean }) {
  const { run, pending } = useAction();
  return <button type="button" disabled={pending || disabled} className={button("primary")} onClick={() => run(() => startPreflight(caseId))}><FileSearch size={17} aria-hidden />{again ? "Granska igen" : "Starta granskning"}</button>;
}

export function AuthorizationActions({ caseId, status, demo }: { caseId: string; status: string | null; demo: boolean }) {
  const { run, pending } = useAction();
  const router = useRouter();
  const [confirm, setConfirm] = useState(false);
  return (
    <div className="flex flex-wrap gap-2">
      {demo && status === "pending" && <button type="button" disabled={pending} className={button("primary")} onClick={() => run(() => openSigningAsCustomer(caseId), { onDone: (url) => router.push(url) })}><PenLine size={17} aria-hidden />Öppna signering som slutkund</button>}
      {status !== "signed" && <button type="button" disabled={pending} className={button(status === "pending" ? "outline" : "primary")} onClick={() => run(() => requestAuthorization(caseId), { success: "Fullmakten är skickad (simulerat)" })}><Send size={17} aria-hidden />{status === null ? "Skicka fullmakt för signering" : "Skicka på nytt"}</button>}
      {(status === "pending" || status === "signed") && <button type="button" className={button("ghost")} onClick={() => setConfirm(true)}>Återkalla</button>}
      <Dialog open={confirm} onClose={() => setConfirm(false)} title="Återkalla fullmakten?">
        <p>Ansökan kan inte skickas förrän slutkunden har signerat en ny fullmakt.</p>
        <div className="mt-6 flex justify-end gap-2"><button type="button" autoFocus className={button("outline")} onClick={() => setConfirm(false)}>Avbryt</button><button type="button" disabled={pending} className={button("danger")} onClick={() => run(() => revokeAuthorization(caseId), { success: "Fullmakten är återkallad", onDone: () => setConfirm(false) })}>Återkalla</button></div>
      </Dialog>
    </div>
  );
}
