/** Startar databasen direkt när serverinstansen startar, i stället för vid det första klicket. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { config } = await import("@/lib/config");
  if (!config.demoMode) return;
  const { getDb } = await import("@/db/client");
  // Väntas inte in. Misslyckas starten försöker nästa anrop igen och visar felet där.
  void getDb().catch((error: unknown) => console.error(JSON.stringify({ level: "error", job: "database", error: String(error) })));
}
