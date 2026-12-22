import { randomUUID } from "node:crypto";

export type OutgoingEmail = { from: string; replyTo: string; to: string; subject: string; text: string; attachments: { filename: string; size: number }[]; idempotencyKey: string };
/** uncertain = leverantören svarade inte. Då får systemet inte skicka igen utan att en människa stämt av. */
export type DeliveryResult = { status: "accepted"; messageId: string } | { status: "failed" | "uncertain"; error: string };

export interface EmailProvider {
  readonly name: string;
  readonly isSimulated: boolean;
  send(email: OutgoingEmail): Promise<DeliveryResult>;
}

/** Skickar ingenting. Mejlet sparas i utkorgen av den som anropar. */
export const mockEmailProvider = (options: { fail?: boolean } = {}): EmailProvider => ({
  name: "mock",
  isSimulated: true,
  async send() {
    if (options.fail) return { status: "failed", error: "Mottagarens server svarade inte (simulerat fel)." };
    return { status: "accepted", messageId: `<${randomUUID()}@mock.byggflode.example>` };
  },
});
