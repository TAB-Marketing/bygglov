import "server-only";
import { toPublicError } from "./errors";

export async function api(fn: () => Promise<Response>): Promise<Response> {
  try {
    return await fn();
  } catch (error) {
    const { code, message, status } = toPublicError(error);
    return Response.json({ success: false, error: { code, message } }, { status });
  }
}
export const ok = (data: unknown, status = 200) => Response.json({ success: true, data }, { status });

export const attachmentHeader = (disposition: "inline" | "attachment", filename: string) =>
  `${disposition}; filename="${filename.normalize("NFD").replace(/[^\x20-\x7e]|["\\]/g, "")}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
