"use client";

import type { MouseEvent, ReactNode } from "react";

/**
 * Tabellrad där ett klick var som helst öppnar radens länk. En osynlig länkyta över raden fungerar inte:
 * i vissa versioner av Safari täcker den hela tabellen, så att sista raden öppnas var man än klickar.
 */
export function LinkRow({ children }: { children: ReactNode }) {
  const open = (e: MouseEvent<HTMLTableRowElement>) => {
    if (e.button > 1 || (e.target as Element).closest("a, button, input, select, label") || getSelection()?.toString()) return;
    const link = e.currentTarget.querySelector("a");
    // Samma tangenter och musknapp följer med, så att raden också går att öppna i en ny flik.
    link?.dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true, view: window, button: e.button, ctrlKey: e.ctrlKey || e.button === 1, metaKey: e.metaKey, shiftKey: e.shiftKey, altKey: e.altKey }));
  };
  return <tr onClick={open} onAuxClick={open} className="cursor-pointer border-b border-line last:border-0 hover:bg-canvas [&>td]:px-3 [&>td]:py-3">{children}</tr>;
}
