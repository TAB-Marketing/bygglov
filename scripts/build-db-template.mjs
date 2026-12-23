// Bygger en tom Postgres-katalog med appens tabeller. En ny serverinstans utan databas läser in den
// i stället för att skapa Postgres från början, vilket annars är den största delen av uppstarten.
import { readdir, readFile, writeFile } from "node:fs/promises";
import { PGlite, types } from "@electric-sql/pglite";

const root = new URL("../", import.meta.url);
const migrations = new URL("supabase/migrations/", root);
const db = await PGlite.create();
await db.exec("create schema if not exists internal; create table internal.migrations (name text primary key)");
for (const name of (await readdir(migrations)).filter((f) => f.endsWith(".sql")).sort()) {
  await db.exec(await readFile(new URL(name, migrations), "utf8"));
  await db.query("insert into internal.migrations values ($1)", [name]);
}
const template = await db.dumpDataDir("gzip");
await writeFile(new URL(".db-template.tar.gz", root), Buffer.from(await template.arrayBuffer()));
await db.close();
console.log(`Databasmallen är byggd (${(template.size / 1e6).toFixed(1)} MB).`);

// Endast den tillfälliga demon får en förifylld mall. Skapa alltid en ny isolerad
// minnesdatabas. Anslut aldrig till en konfigurerad databas under bygget.
process.env.TSX_TSCONFIG_PATH = "scripts/tsconfig.seed.json";
await import("tsx");
const { seed } = await import("../src/demo/seed.ts");
const demo = await PGlite.create({ loadDataDir: template, parsers: { [types.DATE]: (v) => v, [types.NUMERIC]: Number } });
await demo.transaction(async (tx) => seed({
  rows: async (sql, params = []) => (await tx.query(sql, params)).rows,
  one: async (sql, params = []) => (await tx.query(sql, params)).rows[0],
  exec: (sql) => tx.exec(sql),
}));
const snapshot = await demo.dumpDataDir("gzip");
await writeFile(new URL(".demo-template.tar.gz", root), Buffer.from(await snapshot.arrayBuffer()));
await demo.close();
