import "server-only";
import { randomUUID } from "node:crypto";
import type { Db, Q } from "@/db/client";
import { classifyDocument, detectMimeType, sanitizeFilename } from "@/domain/documents";
import { DOCUMENT_LABEL } from "@/domain/labels";
import { canEditDocuments } from "@/domain/state-machine";
import type { DocumentType } from "@/domain/types";
import { config } from "@/lib/config";
import { sha256 } from "@/lib/crypto";
import { AppError, conflict, notFound } from "@/lib/errors";
import { readPdf } from "@/lib/pdf-text";
import { assertCanEdit, assertSameOrganization, type User } from "@/lib/session";
import { storage } from "@/lib/storage";
import { getCaseFor, syncCase, type DocumentRow } from "./case-state";
import { actorOf, addEvent, audit } from "./log";

const EXT: Record<string, string> = { "application/pdf": "pdf", "image/png": "png", "image/jpeg": "jpg" };

type NewDocument = {
  organizationId: string; caseId: string; groupId?: string; version?: number; type: DocumentType; filename: string; bytes: Uint8Array;
  mimeType: string; source: string; uploadedBy: string | null; text?: string; pageCount?: number; createdAt?: Date; reviewStatus?: string;
};

/** Lagrar filen och skapar raden. Behörighet och validering görs av den som anropar. */
export async function storeDocument(q: Q, doc: NewDocument): Promise<string> {
  const group = doc.groupId ?? randomUUID();
  const version = doc.version ?? 1;
  const storagePath = `${doc.organizationId}/${doc.caseId}/${group}/${version}/${randomUUID()}.${EXT[doc.mimeType] ?? "bin"}`;
  await storage.put(q, storagePath, doc.bytes);
  const row = await q.one<{ id: string }>(
    `insert into documents (organization_id, case_id, document_group_id, document_type, original_filename, storage_path, mime_type,
       file_size_bytes, checksum_sha256, version, source, uploaded_by, page_count, text_content, created_at, review_status)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,coalesce($15, now()),$16) returning id`,
    [doc.organizationId, doc.caseId, group, doc.type, doc.filename, storagePath, doc.mimeType, doc.bytes.byteLength, sha256(doc.bytes), version,
      doc.source, doc.uploadedBy, doc.pageCount ?? 1, doc.text ?? null, doc.createdAt ?? null, doc.reviewStatus ?? "pending"],
  );
  return row!.id;
}

export async function uploadDocument(db: Db, user: User, input: {
  caseId: string; filename: string; bytes: Uint8Array; type?: DocumentType; replaces?: string; taskId?: string;
}): Promise<{ id: string; type: DocumentType }> {
  assertCanEdit(user);
  if (input.bytes.byteLength === 0) throw new AppError("EMPTY_FILE", "Filen är tom.", 422);
  if (input.bytes.byteLength > config.maxFileSizeMb * 1_000_000) {
    throw new AppError("FILE_TOO_LARGE", `Filen är större än ${config.maxFileSizeMb} MB.`, 413);
  }
  const mimeType = detectMimeType(input.bytes);
  if (!mimeType) throw new AppError("UNSUPPORTED_FILE", "Filen måste vara en PDF, PNG eller JPG.", 422);
  // Kontrollera åtkomst före den tyngre PDF-läsningen.
  await getCaseFor(db, user, input.caseId);

  let text = "";
  let pageCount = 1;
  if (mimeType === "application/pdf") {
    try {
      ({ text, pageCount } = await readPdf(input.bytes));
    } catch {
      throw new AppError("UNREADABLE_PDF", "PDF-filen går inte att öppna. Den kan vara skadad eller lösenordsskyddad.", 422);
    }
  }
  const filename = sanitizeFilename(input.filename);

  return db.tx(async (q) => {
    const c = await getCaseFor(q, user, input.caseId);
    if (!canEditDocuments(c.status)) throw conflict("Handlingarna är låsta medan ansökan är hos kommunen.");
    const task = input.taskId
      ? await q.one<{ id: string; document_type: DocumentType | null; title: string }>("select id, document_type, title from tasks where id = $1 and case_id = $2 and status in ('open','in_progress')", [input.taskId, c.id])
      : undefined;
    if (input.taskId && !task) throw notFound("Uppgiften");

    let previous: DocumentRow | undefined;
    if (input.replaces) {
      previous = await q.one<DocumentRow>("select * from documents where id = $1 and case_id = $2 and is_current and deleted_at is null", [input.replaces, c.id]);
      if (!previous || previous.source === "signature" || previous.source === "municipality") throw notFound("Handlingen som ska ersättas");
      await q.rows("update documents set is_current = false where id = $1", [previous.id]);
    }
    const type = previous?.document_type ?? input.type ?? task?.document_type ?? classifyDocument(filename, text);
    const id = await storeDocument(q, {
      organizationId: c.organization_id, caseId: c.id, groupId: previous?.document_group_id, version: previous ? previous.version + 1 : 1,
      type, filename, bytes: input.bytes, mimeType, text, pageCount, source: user.isInternal ? "internal_upload" : "customer_upload", uploadedBy: user.id,
    });
    await addEvent(q, c, actorOf(user), {
      type: "document",
      title: previous ? `${DOCUMENT_LABEL[type]} ersattes med version ${previous.version + 1}` : `${DOCUMENT_LABEL[type]} laddades upp`,
      description: filename,
    });
    await audit(q, actorOf(user), "document.upload", { type: "document", id, organizationId: c.organization_id }, { type, replaces: previous?.id });
    if (task) {
      await q.rows("update tasks set status = 'completed', completed_at = now(), completed_by = $2 where id = $1", [task.id, user.id]);
      await addEvent(q, c, actorOf(user), { type: "task", title: `Uppgift klar: ${task.title}` });
    }
    await syncCase(q, c.id);
    return { id, type };
  });
}

export async function getDocumentFor(q: Q, user: User, documentId: string): Promise<DocumentRow> {
  const doc = /^[0-9a-f-]{36}$/i.test(documentId)
    ? await q.one<DocumentRow>("select * from documents where id = $1 and deleted_at is null", [documentId]) : undefined;
  if (!doc) throw notFound("Handlingen");
  assertSameOrganization(user, doc.organization_id, "Handlingen");
  return doc;
}

async function editable(q: Q, user: User, documentId: string) {
  assertCanEdit(user);
  const doc = await getDocumentFor(q, user, documentId);
  const c = await getCaseFor(q, user, doc.case_id);
  if (!canEditDocuments(c.status)) throw conflict("Handlingarna är låsta medan ansökan är hos kommunen.");
  if (doc.source === "signature" || doc.source === "municipality") throw conflict("Den här handlingen kan inte ändras.");
  return { doc, c };
}

export async function changeDocumentType(db: Db, user: User, documentId: string, type: DocumentType): Promise<string> {
  return db.tx(async (q) => {
    const { doc, c } = await editable(q, user, documentId);
    if (type === "power_of_attorney" || type === "municipal_decision") throw conflict("Den typen sätts bara av systemet.");
    await q.rows("update documents set document_type = $1, review_status = 'pending' where document_group_id = $2 and case_id = $3", [type, doc.document_group_id, c.id]);
    await addEvent(q, c, actorOf(user), { type: "document", title: `Dokumenttyp ändrad till ${DOCUMENT_LABEL[type].toLowerCase()}`, description: doc.original_filename });
    await syncCase(q, c.id);
    return c.id;
  });
}

export async function deleteDocument(db: Db, user: User, documentId: string): Promise<string> {
  return db.tx(async (q) => {
    const { doc, c } = await editable(q, user, documentId);
    const sent = await q.one("select 1 from submission_documents sd join documents d on d.id = sd.document_id where d.document_group_id = $1 limit 1", [doc.document_group_id]);
    if (sent) throw conflict("Handlingen har skickats till kommunen och måste finnas kvar. Ladda upp en ny version i stället.");
    await q.rows("update documents set deleted_at = now(), is_current = false where document_group_id = $1", [doc.document_group_id]);
    await addEvent(q, c, actorOf(user), { type: "document", title: `${DOCUMENT_LABEL[doc.document_type]} togs bort`, description: doc.original_filename });
    await audit(q, actorOf(user), "document.delete", { type: "document", id: doc.id, organizationId: c.organization_id });
    await syncCase(q, c.id);
    return c.id;
  });
}
