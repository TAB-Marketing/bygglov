"use client";

import { useRouter } from "next/navigation";
import { useCallback, useTransition } from "react";
import { toast } from "sonner";
import type { ActionResult } from "@/app/actions";

/** Skickas efter varje ändring, så att bevakningen av pågående arbete vaknar direkt. */
export const CHANGED = "byggflode:changed";

/** Kör en server action, visar fel som toast och hämtar om sidans data. */
export function useAction() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const run = useCallback(<T,>(action: () => Promise<ActionResult<T>>, options: { success?: string | ((data: T) => string | null); onDone?: (data: T) => void } = {}) => {
    start(async () => {
      let result: ActionResult<T>;
      try { result = await action(); } catch { toast.error("Ingen kontakt med servern. Försök igen."); return; }
      if (!result.ok) { toast.error(result.error); router.refresh(); return; }
      const message = typeof options.success === "function" ? options.success(result.data) : options.success;
      if (message) toast.success(message);
      options.onDone?.(result.data);
      // Serveråtgärden returnerar redan den uppdaterade vyn.
      window.dispatchEvent(new Event(CHANGED));
    });
  }, [router]);
  return { run, pending };
}
