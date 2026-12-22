import "server-only";
import { mkdirSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { PGlite, types, type Transaction } from "@electric-sql/pglite";
import { assertDemoMode, config } from "@/lib/config";

/**
 * Minsta möjliga databasgränssnitt: SQL in, rader ut. Demoläget kör Postgres i processen (PGlite),
 * så samma SQL och samma migrationer kan flyttas till Supabase genom att byta ut den här filen.
 */
export type Q = {
  rows<T>(sql: string, params?: unknown[]): Promise<T[]>;
  one<T>(sql: string, params?: unknown[]): Promise<T | undefined>;
};
export type Db = Q & { tx<T>(fn: (q: Q) => Promise<T>): Promise<T>; exec(sql: string): Promise<unknown> };

const wrap = (client: PGlite | Transaction): Q => ({
  rows: async <T>(sql: string, params: unknown[] = []) => (await client.query<T>(sql, params)).rows,
  one: async <T>(sql: string, params: unknown[] = []) => (await client.query<T>(sql, params)).rows[0],
});

export async function openDatabase(dataDir?: string): Promise<Db> {
  if (dataDir) mkdirSync(path.dirname(dataDir), { recursive: true });
  const client = await PGlite.create({
    dataDir,
    // Kalenderdatum ska vara strängar, annars flyttar tidszonen dem en dag.
    parsers: { [types.DATE]: (v) => v, [types.NUMERIC]: Number },
  });
  return { ...wrap(client), tx: (fn) => client.transaction((t) => fn(wrap(t))), exec: (sql) => client.exec(sql) };
}

export async function migrate(db: Db): Promise<void> {
  await db.exec("create schema if not exists internal; create table if not exists internal.migrations (name text primary key)");
  const done = new Set((await db.rows<{ name: string }>("select name from internal.migrations")).map((r) => r.name));
  const dir = path.join(process.cwd(), "supabase/migrations");
  for (const name of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
    if (done.has(name)) continue;
    await db.exec(`begin; ${readFileSync(path.join(dir, name), "utf8")}; insert into internal.migrations values ('${name}'); commit;`);
  }
}

// Next kan ladda modulen flera gånger. En PGlite-katalog får bara öppnas en gång per process.
const holder = globalThis as unknown as { __byggflodeDb?: Promise<Db> };

export function getDb(): Promise<Db> {
  assertDemoMode();
  holder.__byggflodeDb ??= (async () => {
    const db = await openDatabase(path.resolve(/* turbopackIgnore: true */ process.cwd(), config.dataDir, "db"));
    await migrate(db);
    const seeded = await db.one("select 1 from organizations limit 1");
    if (!seeded) await (await import("@/demo/seed")).seed(db);
    return db;
  })().catch((error) => {
    holder.__byggflodeDb = undefined;
    throw error;
  });
  return holder.__byggflodeDb;
}

export async function resetDemo(): Promise<void> {
  const db = await getDb();
  const sessions = await db.rows<{ token_hash: string; user_id: string; expires_at: Date }>("select * from sessions");
  await db.exec("drop schema public cascade; create schema public; delete from internal.migrations;");
  await (await import("@/lib/storage")).storage.clear();
  await migrate(db);
  await (await import("@/demo/seed")).seed(db);
  // Demoanvändarna har fasta id:n, så den som återställer förblir inloggad.
  for (const s of sessions) await db.rows("insert into sessions values ($1, $2, $3)", [s.token_hash, s.user_id, s.expires_at]);
}
