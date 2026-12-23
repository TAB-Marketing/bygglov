import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { getDb } from "@/db/client";
import { DOCUMENT_TYPES, type DocumentType } from "@/domain/types";
import { api, ok } from "@/lib/api";
import { config } from "@/lib/config";
import { AppError, forbidden } from "@/lib/errors";
import { requireUser } from "@/lib/session";
import { uploadDocument } from "@/services/documents";
import { processPreflight, reviewAfterTasks } from "@/services/preflight";

export async function POST(request: Request, { params }: RouteContext<"/api/cases/[caseId]/documents">) {
  return api(async () => {
    const user = await requireUser();
    // Server actions kontrollerar ursprung automatiskt, route handlers gör det inte.
    const origin = request.headers.get("origin");
    if (origin && new URL(origin).host !== request.headers.get("host")) throw forbidden();
    if (Number(request.headers.get("content-length") ?? 0) > config.maxFileSizeMb * 1_000_000 + 100_000) {
      throw new AppError("FILE_TOO_LARGE", `Filen är större än ${config.maxFileSizeMb} MB.`, 413);
    }
    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File)) throw new AppError("NO_FILE", "Ingen fil skickades.", 400);
    const value = (key: string) => { const v = form.get(key); return typeof v === "string" && v ? v : undefined; };
    const type = value("type");
    if (type && !DOCUMENT_TYPES.includes(type as DocumentType)) throw new AppError("INVALID_TYPE", "Okänd dokumenttyp.", 422);
    const db = await getDb();
    const { caseId } = await params;
    const result = await uploadDocument(db, user, {
      caseId, filename: file.name, bytes: new Uint8Array(await file.arrayBuffer()),
      type: type as DocumentType | undefined, replaces: value("replaces"), taskId: value("taskId"),
    });
    if (value("taskId")) {
      const runId = await reviewAfterTasks(db, user, caseId);
      if (runId) after(() => processPreflight(db, runId));
    }
    revalidatePath("/", "layout");
    return ok(result, 201);
  });
}
