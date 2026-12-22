import { zipSync } from "fflate";
import { getDb } from "@/db/client";
import { coverSheetPdf } from "@/demo/drawings";
import { api, attachmentHeader } from "@/lib/api";
import { conflict } from "@/lib/errors";
import { assertInternal, requireUser } from "@/lib/session";
import { storage } from "@/lib/storage";
import { getCaseFor } from "@/services/case-state";
import { ensureDraft, getAttachments } from "@/services/submissions";

/** ZIP med alla bilagor, följebrevet och ett försättsblad. Används när kommunen kräver e-tjänst. */
export async function GET(_request: Request, { params }: RouteContext<"/api/cases/[caseId]/package">) {
  return api(async () => {
    const user = await requireUser();
    assertInternal(user);
    const db = await getDb();
    const c = await getCaseFor(db, user, (await params).caseId);
    const draft = await db.tx((q) => ensureDraft(q, c.id));
    if (!draft) throw conflict("Dokumentpaketet kan skapas när ärendet är redo att skickas.");
    const attachments = (await getAttachments(db, c.case_number, draft.id)).filter((a) => a.included);
    const names = (await db.one<{ organization: string; municipality: string }>("select o.name as organization, m.name as municipality from organizations o, municipalities m where o.id = $1 and m.id = $2", [c.organization_id, c.municipality_id]))!;
    const cover = await coverSheetPdf({ property: c.property_designation, caseNumber: c.case_number, ...names, files: attachments.map((a) => a.filename) });
    const files: Record<string, Uint8Array> = {
      [`${c.case_number}_00_Forsattsblad.pdf`]: cover.bytes,
      [`${c.case_number}_Foljebrev.txt`]: new TextEncoder().encode(`${draft.subject}\n\n${draft.body_text}\n`),
    };
    for (const a of attachments) files[a.filename] = new Uint8Array(await storage.get(a.storage_path));
    return new Response(zipSync(files, { level: 0 }) as Uint8Array<ArrayBuffer>, {
      headers: { "Content-Type": "application/zip", "Content-Disposition": attachmentHeader("attachment", `${c.case_number}.zip`), "Cache-Control": "private, no-store" },
    });
  });
}
