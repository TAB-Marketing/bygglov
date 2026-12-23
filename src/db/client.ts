import "server-only";
import { existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { PGlite, types, type Transaction } from "@electric-sql/pglite";
import { Pool, types as pgTypes, type PoolClient } from "pg";
import { assertDemoMode, config } from "@/lib/config";

/**
 * Minsta möjliga databasgränssnitt: SQL in, rader ut. Lokalt körs Postgres i processen (PGlite).
 * Med DATABASE_URL används en vanlig Postgres, vilket krävs där disken inte sparas, som på Vercel.
 */
export type Q = {
  rows<T>(sql: string, params?: unknown[]): Promise<T[]>;
  one<T>(sql: string, params?: unknown[]): Promise<T | undefined>;
  /** Kör flera satser i följd, utan parametrar. */
  exec(sql: string): Promise<unknown>;
};
/** schema innehåller appens tabeller och meta listan över körda migrationer. */
export type Db = Q & { tx<T>(fn: (q: Q) => Promise<T>): Promise<T>; schema: string; meta: string };

const wrap = (client: PGlite | Transaction): Q => ({
  rows: async <T>(sql: string, params: unknown[] = []) => (await client.query<T>(sql, params)).rows,
  one: async <T>(sql: string, params: unknown[] = []) => (await client.query<T>(sql, params)).rows[0],
  exec: (sql) => client.exec(sql),
});

export async function openDatabase(dataDir?: string): Promise<Db> {
  if (dataDir) mkdirSync(path.dirname(dataDir), { recursive: true });
  // En färdig tom databas går mer än dubbelt så fort att läsa in som att skapa. Mallen byggs av npm run build.
  const snapshot = path.join(process.cwd(), ".demo-template.tar.gz");
  const template = !dataDir && config.isTemporary && existsSync(snapshot)
    ? snapshot : path.join(process.cwd(), ".db-template.tar.gz");
  const isNew = !dataDir || !existsSync(dataDir);
  const client = await PGlite.create({
    dataDir,
    loadDataDir: isNew && existsSync(template) ? new Blob([readFileSync(template)]) : undefined,
    // Kalenderdatum ska vara strängar, annars flyttar tidszonen dem en dag.
    parsers: { [types.DATE]: (v) => v, [types.NUMERIC]: Number },
  });
  return { ...wrap(client), tx: (fn) => client.transaction((t) => fn(wrap(t))), schema: "public", meta: "internal" };
}

const wrapPg = (client: Pool | PoolClient): Q => ({
  rows: async <T>(sql: string, params: unknown[] = []) => (await client.query(sql, params)).rows as T[],
  one: async <T>(sql: string, params: unknown[] = []) => (await client.query(sql, params)).rows[0] as T | undefined,
  exec: (sql) => client.query(sql),
});

/** Egna scheman, så att en återställning av demon aldrig rör något annat i samma databas. */
export function openPostgres(connectionString: string): Db {
  const schema = "byggflode";
  const { DATE, NUMERIC, INT8 } = pgTypes.builtins;
  const pool = new Pool({
    connectionString,
    max: 5,
    idleTimeoutMillis: 10_000,
    types: { getTypeParser: ((oid: number, format?: "text") => oid === DATE ? (v: string) => v : oid === NUMERIC || oid === INT8 ? Number : pgTypes.getTypeParser(oid, format)) as typeof pgTypes.getTypeParser },
    onConnect: async (client) => { await client.query(`set search_path to ${schema}`); },
  });
  // Utan lyssnare stoppar en tappad anslutning hela processen.
  pool.on("error", (error) => console.error(JSON.stringify({ level: "error", job: "database", error: error.message })));
  return {
    ...wrapPg(pool), schema, meta: "byggflode_meta",
    async tx(fn) {
      const client = await pool.connect();
      let broken = false;
      try {
        await client.query("begin");
        // PGlite kör en transaktion i taget, och kontroller som "är utkastet redan skickat?" bygger på det.
        // Låset ger samma ordning här, även mellan serverinstanser. Vid hög last kan det delas upp per ärende.
        await client.query("select pg_advisory_xact_lock(727274)");
        const result = await fn(wrapPg(client));
        await client.query("commit");
        return result;
      } catch (error) {
        await client.query("rollback").catch(() => { broken = true; });
        throw error;
      } finally {
        client.release(broken);
      }
    },
  };
}

type Names = Pick<Db, "schema" | "meta">;

export async function migrate(q: Q, { schema, meta }: Names): Promise<void> {
  await q.exec(`create schema if not exists ${schema}; create schema if not exists ${meta}; create table if not exists ${meta}.migrations (name text primary key)`);
  const done = new Set((await q.rows<{ name: string }>(`select name from ${meta}.migrations`)).map((r) => r.name));
  const dir = path.join(process.cwd(), "supabase/migrations");
  for (const name of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
    if (done.has(name)) continue;
    await q.exec(readFileSync(path.join(dir, name), "utf8"));
    await q.rows(`insert into ${meta}.migrations values ($1)`, [name]);
  }
}

// Next kan ladda modulen flera gånger. En PGlite-katalog får bara öppnas en gång per process.
const holder = globalThis as unknown as { __byggflodeDb?: Promise<Db> };

export function getDb(): Promise<Db> {
  assertDemoMode();
  holder.__byggflodeDb ??= (async () => {
    const started = performance.now();
    const db = config.databaseUrl ? openPostgres(config.databaseUrl) : await openDatabase(config.isTemporary ? undefined : path.resolve(/* turbopackIgnore: true */ process.cwd(), config.dataDir, "db"));
    await db.tx(async (q) => {
      await migrate(q, db);
      if (!await q.one("select 1 from organizations limit 1")) await (await import("@/demo/seed")).seed(q);
    });
    console.log(JSON.stringify({ level: "info", job: "database", store: config.databaseUrl ? "postgres" : config.isTemporary ? "memory" : "disk", startMs: Math.round(performance.now() - started) }));
    return db;
  })().catch((error) => {
    holder.__byggflodeDb = undefined;
    throw error;
  });
  return holder.__byggflodeDb;
}

export async function resetDemo(): Promise<void> {
  const db = await getDb();
  await db.tx(async (q) => {
    const sessions = await q.rows<{ token_hash: string; user_id: string; expires_at: Date }>("select * from sessions");
    await q.exec(`drop schema ${db.schema} cascade; delete from ${db.meta}.migrations`);
    await migrate(q, db);
    await (await import("@/demo/seed")).seed(q);
    // Demoanvändarna har fasta id:n, så den som återställer förblir inloggad.
    for (const s of sessions) await q.rows("insert into sessions values ($1, $2, $3)", [s.token_hash, s.user_id, s.expires_at]);
  });
}
