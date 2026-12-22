export class AppError extends Error {
  constructor(readonly code: string, message: string, readonly status = 400) {
    super(message);
    this.name = "AppError";
  }
}

export const notFound = (what = "Sidan") => new AppError("NOT_FOUND", `${what} finns inte eller så saknar du behörighet.`, 404);
export const forbidden = () => new AppError("FORBIDDEN", "Din roll har inte behörighet att göra detta.", 403);
export const conflict = (message: string) => new AppError("CONFLICT", message, 409);

/** Loggar oväntade fel på servern och lämnar bara ut ett referensnummer till användaren. */
export function toPublicError(error: unknown): { code: string; message: string; status: number } {
  if (error instanceof AppError) return { code: error.code, message: error.message, status: error.status };
  const requestId = crypto.randomUUID().slice(0, 8);
  console.error(JSON.stringify({ level: "error", requestId, error: error instanceof Error ? error.stack : String(error) }));
  return { code: "INTERNAL", message: `Något gick fel hos oss. Försök igen. Referens: ${requestId}`, status: 500 };
}
