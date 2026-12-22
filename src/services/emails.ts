import "server-only";
import { randomUUID } from "node:crypto";
import type { Q } from "@/db/client";
import { config } from "@/lib/config";

/** Sparar ett utgående mejl i den simulerade utkorgen. Inget lämnar datorn. */
export async function recordOutbound(q: Q, mail: {
  caseId: string; organizationId: string; submissionId?: string; audience: "customer" | "municipality"; to: string; subject: string; body: string;
  messageId?: string; status?: "sent" | "failed"; createdAt?: Date;
}): Promise<string> {
  const messageId = mail.messageId ?? `<${randomUUID()}@${config.inboundDomain}>`;
  await q.rows(
    `insert into email_messages (organization_id, case_id, submission_id, direction, audience, provider, provider_message_id, sender_email, recipient_email, subject, body_text, status, created_at)
     values ($1,$2,$3,'outbound',$4,'mock',$5,$6,$7,$8,$9,$10,coalesce($11, now()))`,
    [mail.organizationId, mail.caseId, mail.submissionId ?? null, mail.audience, messageId, config.senderAddress, mail.to, mail.subject, mail.body, mail.status ?? "sent", mail.createdAt ?? null],
  );
  return messageId;
}
export const replyAddress = (caseNumber: string) => `arende+${caseNumber}@${config.inboundDomain}`;
