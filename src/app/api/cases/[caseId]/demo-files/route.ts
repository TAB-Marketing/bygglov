import { zipSync } from "fflate";
import { getDb } from "@/db/client";
import { exampleFiles } from "@/demo/examples";
import { api, attachmentHeader } from "@/lib/api";
import { assertDemoMode } from "@/lib/config";
import { requireUser } from "@/lib/session";
import { getCaseFor } from "@/services/case-state";

/** ZIP med påhittade ritningar och handlingar för ärendet, att ladda upp själv i demon. */
export async function GET(_request: Request, { params }: RouteContext<"/api/cases/[caseId]/demo-files">) {
  return api(async () => {
    assertDemoMode();
    const user = await requireUser();
    const db = await getDb();
    const c = await getCaseFor(db, user, (await params).caseId);
    return new Response(zipSync(await exampleFiles(db, c), { level: 0 }) as Uint8Array<ArrayBuffer>, {
      headers: { "Content-Type": "application/zip", "Content-Disposition": attachmentHeader("attachment", `Demofiler ${c.property_designation.replace(/[^\p{L}\p{N}]+/gu, " ")}.zip`), "Cache-Control": "private, no-store" },
    });
  });
}
