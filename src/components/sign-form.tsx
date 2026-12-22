"use client";

import { useState } from "react";
import { answerSigning } from "@/app/actions";
import { button } from "./ui/primitives";
import { useAction } from "./use-action";

export function SignForm({ token }: { token: string }) {
  const { run, pending } = useAction();
  const [signing, setSigning] = useState(false);
  const sign = () => {
    setSigning(true);
    run(async () => { await new Promise((r) => setTimeout(r, 1400)); const result = await answerSigning(token, "sign"); if (!result.ok) setSigning(false); return result; });
  };
  return (
    <div className="flex flex-wrap items-center gap-3">
      <button type="button" disabled={pending} onClick={sign} className={button("primary", "md", "min-h-12 max-sm:w-full")}>Simulera signering med BankID</button>
      <button type="button" disabled={pending} onClick={() => run(() => answerSigning(token, "decline"))} className={button("ghost", "md", "max-sm:w-full")}>Avböj</button>
      <p role="status" className="text-sm text-muted">{signing && pending ? "Simulerar signering…" : ""}</p>
    </div>
  );
}
