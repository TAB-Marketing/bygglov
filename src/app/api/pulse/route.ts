import { getDb } from "@/db/client";
import { api, ok } from "@/lib/api";
import { requireUser } from "@/lib/session";

/** Ett litet värde som ändras när något har hänt. Sidan hämtar om sina data först då. */
export async function GET() {
  return api(async () => {
    const user = await requireUser();
    const db = await getDb();
    const row = await db.one<{ v: string }>(
      `select concat_ws('|', max(c.last_activity_at), sum(c.revision), count(c.*),
          (select count(*) from notifications where user_id = $1 and read_at is null),
          (select string_agg(p.id || p.status || coalesce(p.step,''), ',') from preflight_runs p where p.status in ('queued','processing') and ($2::uuid is null or p.organization_id = $2::uuid))) as v
         from cases c where $2::uuid is null or c.organization_id = $2::uuid`, [user.id, user.isInternal ? null : user.organizationId]);
    return ok(row?.v ?? "");
  });
}
