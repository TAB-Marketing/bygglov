"use client";

import { useRouter } from "next/navigation";
import { DocumentViewer } from "../document-viewer";
import { Dialog } from "../ui/dialog";

/** Öppnas av ?dok= i adressen, så att länken från ett granskningsresultat går att dela. */
export function ViewDialog({ document, page, closeHref }: { document: { id: string; name: string; label: string; mimeType: string } | null; page: number; closeHref: string }) {
  const router = useRouter();
  return (
    <Dialog wide open={document !== null} onClose={() => router.replace(closeHref, { scroll: false })} title={document?.label ?? ""}>
      {document && <div className="h-[70dvh]"><DocumentViewer key={document.id} id={document.id} name={document.name} mimeType={document.mimeType} page={page} /></div>}
    </Dialog>
  );
}
