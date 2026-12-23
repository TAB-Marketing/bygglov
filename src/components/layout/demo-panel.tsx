"use client";

import { ArrowLeftRight, RotateCcw } from "lucide-react";
import { useState } from "react";
import { resetDemoData, signIn } from "@/app/actions";
import { Dialog } from "@/components/ui/dialog";
import { button } from "@/components/ui/primitives";
import { useAction } from "@/components/use-action";

export function DemoPanel({ area, temporary }: { temporary: boolean; area: "portal" | "admin" }) {
  const [open, setOpen] = useState(false);
  const { run, pending } = useAction();
  const other = area === "portal" ? { email: "lina@byggflode.example", label: "Byt till granskare" } : { email: "anna@exempelhus.example", label: "Byt till byggföretag" };
  return (
    <div className="rounded-2xl bg-pine-800 p-4 text-sm">
      <p className="text-base font-semibold text-lime">Demoläge</p>
      <p className="mt-1 text-white/85">AI, BankID och e-post simuleras. {temporary && "Ändringar kan försvinna."}</p>
      <form action={signIn} className="mt-3">
        <input type="hidden" name="email" value={other.email} />
        <button className={button("primary", "sm", "w-full rounded-xl")}><ArrowLeftRight size={16} aria-hidden />{other.label}</button>
      </form>
      <button type="button" onClick={() => setOpen(true)} className="mt-1.5 flex min-h-9 w-full items-center justify-center gap-2 rounded-xl text-white/85 hover:bg-white/8 hover:text-white"><RotateCcw size={15} aria-hidden />Återställ demodata</button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Återställa demodatan?">
        <p className="text-base">Alla ändringar och uppladdade filer tas bort och ersätts med den ursprungliga exempeldatan. Det går inte att ångra.</p>
        <div className="mt-6 flex justify-end gap-2">
          <button type="button" autoFocus className={button("outline")} onClick={() => setOpen(false)}>Avbryt</button>
          <button type="button" disabled={pending} className={button("danger")} onClick={() => run(resetDemoData, { success: "Demodatan är återställd", onDone: () => setOpen(false) })}>{pending ? "Återställer…" : "Återställ"}</button>
        </div>
      </Dialog>
    </div>
  );
}
