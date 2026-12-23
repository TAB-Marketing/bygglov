import "server-only";
import type { Q } from "@/db/client";

/** Privat fillagring i databasen. Filer lämnas bara ut via behörighetskontrollerade routes. */
export const storage = {
  async put(q: Q, path: string, bytes: Uint8Array) {
    await q.rows("insert into stored_files (path, content) values ($1, $2)", [path, Buffer.from(bytes)]);
  },
  async get(q: Q, path: string): Promise<Uint8Array<ArrayBuffer>> {
    const file = await q.one<{ content: Uint8Array }>("select content from stored_files where path = $1", [path]);
    if (!file) throw new Error(`Stored file is missing: ${path}`);
    return new Uint8Array(file.content);
  },
};
