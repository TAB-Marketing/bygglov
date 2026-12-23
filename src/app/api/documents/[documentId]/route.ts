import { getDb } from "@/db/client";
import { api, attachmentHeader } from "@/lib/api";
import { requireUser } from "@/lib/session";
import { storage } from "@/lib/storage";
import { getDocumentFor } from "@/services/documents";

export async function GET(request: Request, { params }: RouteContext<"/api/documents/[documentId]">) {
  return api(async () => {
    const user = await requireUser();
    const db = await getDb();
    const doc = await getDocumentFor(db, user, (await params).documentId);
    const download = new URL(request.url).searchParams.has("ladda-ned");
    return new Response(await storage.get(db, doc.storage_path), {
      headers: { "Content-Type": doc.mime_type, "Content-Disposition": attachmentHeader(download ? "attachment" : "inline", doc.original_filename), "Cache-Control": "private, no-store" },
    });
  });
}
