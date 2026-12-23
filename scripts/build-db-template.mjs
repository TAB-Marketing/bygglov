// Bygger en tom Postgres-katalog med appens tabeller. En ny serverinstans utan databas läser in den
// i stället för att skapa Postgres från början, vilket annars är den största delen av uppstarten.
import { readdir, readFile, writeFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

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
