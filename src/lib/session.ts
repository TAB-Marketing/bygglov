import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { getDb } from "@/db/client";
import type { Role } from "@/domain/types";
import { assertDemoMode, config } from "./config";
import { randomToken, sha256 } from "./crypto";
import { AppError, forbidden, notFound } from "./errors";

export type User = {
  id: string;
  name: string;
  email: string;
  role: Role;
  isInternal: boolean;
  organizationId: string | null;
  organizationName: string | null;
};

const COOKIE = "bf_session";
/** Bara utan databas: demokontots adress, så att en annan serverinstans känner igen den som är inloggad. */
const DEMO_COOKIE = "bf_demo";
const COOKIE_OPTIONS = { httpOnly: true, sameSite: "lax", path: "/", maxAge: 7 * 86_400, secure: process.env.NODE_ENV === "production" && (process.env.VERCEL === "1" || process.env.APP_URL?.startsWith("https")) } as const;

const SELECT_USER = `select p.id, p.first_name || ' ' || p.last_name as name, p.email,
            coalesce(i.role, m.role::text) as role, i.user_id is not null as "isInternal",
            m.organization_id as "organizationId", o.name as "organizationName"
       from profiles p
       left join internal_users i on i.user_id = p.id
       left join organization_members m on m.user_id = p.id
       left join organizations o on o.id = m.organization_id`;

export const getUser = cache(async (): Promise<User | null> => {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (!token) return null;
  const db = await getDb();
  let row = await db.one<User>(`${SELECT_USER} join sessions s on s.user_id = p.id where s.token_hash = $1 and s.expires_at > now() limit 1`, [sha256(token)]);
  // Sessionen kan ligga i en annan instans minne. Demokontona saknar lösenord, så adressen ger ingen ny åtkomst.
  const demoEmail = jar.get(DEMO_COOKIE)?.value;
  if (!row && demoEmail && config.isTemporary && config.demoMode) row = await db.one<User>(`${SELECT_USER} where p.email = $1 limit 1`, [demoEmail]);
  return row?.role ? row : null;
});

/** För sidor: skickar till inloggning eller rätt portal. */
export async function requirePortalUser(): Promise<User & { organizationId: string }> {
  const user = await getUser();
  if (!user) redirect("/login");
  if (!user.organizationId) redirect("/admin");
  return user as User & { organizationId: string };
}
export async function requireInternalUser(): Promise<User> {
  const user = await getUser();
  if (!user) redirect("/login");
  if (!user.isInternal) redirect("/dashboard");
  return user;
}

/** För mutationer och API: kastar i stället för att omdirigera. */
export async function requireUser(): Promise<User> {
  const user = await getUser();
  if (!user) throw new AppError("UNAUTHORIZED", "Du behöver logga in igen.", 401);
  return user;
}

export function assertInternal(user: User): void {
  if (!user.isInternal) throw forbidden();
}
export function assertCanEdit(user: User): void {
  if (user.role === "viewer") throw forbidden();
}
/** Fel organisation ger 404, så att det inte går att ta reda på vilka ärenden som finns. */
export function assertSameOrganization(user: User, organizationId: string, what = "Ärendet"): void {
  if (!user.isInternal && user.organizationId !== organizationId) throw notFound(what);
}

/** Demoinloggning utan lösenord. Finns bara i demoläge. */
export async function signInAs(email: string): Promise<User["isInternal"]> {
  assertDemoMode();
  const db = await getDb();
  const profile = await db.one<{ id: string; internal: boolean }>(
    "select p.id, i.user_id is not null as internal from profiles p left join internal_users i on i.user_id = p.id where p.email = $1", [email],
  );
  if (!profile) throw notFound("Demokontot");
  const jar = await cookies();
  const previous = jar.get(COOKIE)?.value;
  if (previous) await db.rows("delete from sessions where token_hash = $1", [sha256(previous)]);
  const token = randomToken();
  await db.rows("insert into sessions (token_hash, user_id, expires_at) values ($1, $2, now() + interval '7 days')", [sha256(token), profile.id]);
  jar.set(COOKIE, token, COOKIE_OPTIONS);
  if (config.isTemporary) jar.set(DEMO_COOKIE, email, COOKIE_OPTIONS);
  return profile.internal;
}

export async function signOut(): Promise<void> {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (token) await (await getDb()).rows("delete from sessions where token_hash = $1", [sha256(token)]);
  jar.delete(COOKIE);
  jar.delete(DEMO_COOKIE);
}
