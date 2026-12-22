"use client";

import clsx from "clsx";
import { X } from "lucide-react";
import { useEffect, useId, useRef, type ReactNode } from "react";
import { button } from "./primitives";

/** Inbyggd <dialog>: fokus, Esc och inert bakgrund sköts av webbläsaren. */
export function Dialog({ open, onClose, title, wide, children }: { open: boolean; onClose: () => void; title: string; wide?: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  return (
    <dialog ref={ref} className={clsx("modal", wide && "wide")} aria-labelledby={id} onClose={(e) => { if (e.target === ref.current) onClose(); }}>
      {open && (
        <div className="p-6">
          <div className="mb-4 flex items-start justify-between gap-4">
            <h1 id={id} className="text-xl font-semibold">{title}</h1>
            <button type="button" className={button("ghost", "icon", "-mt-1.5 -mr-2")} onClick={onClose} aria-label="Stäng"><X size={20} aria-hidden /></button>
          </div>
          {children}
        </div>
      )}
    </dialog>
  );
}
