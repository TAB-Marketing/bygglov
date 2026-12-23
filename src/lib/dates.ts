import { format, formatDistanceToNowStrict } from "date-fns";
import { sv } from "date-fns/locale";

const TZ = "Europe/Stockholm";
const part = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("sv-SE", { timeZone: TZ, ...options });
const isoDay = part({ year: "numeric", month: "2-digit", day: "2-digit" });
const time = part({ hour: "2-digit", minute: "2-digit" });
const dayMonth = part({ day: "numeric", month: "short", year: "numeric" });

/** Kalenderdagen i svensk tid, som 2026-12-22. */
export const toDay = (date: Date) => isoDay.format(date);
export const today = () => toDay(new Date());
export const addDays = (day: string, n: number) => {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
export const daysUntil = (day: string) => Math.round((Date.parse(`${day}T12:00:00Z`) - Date.parse(`${today()}T12:00:00Z`)) / 86_400_000);

export const formatTime = (date: Date) => time.format(date);
export const formatDate = (date: Date | string) => dayMonth.format(typeof date === "string" ? new Date(`${date}T12:00:00Z`) : date);
export const formatDateTime = (date: Date) => `${formatDate(date)} ${formatTime(date)}`;
export const formatLongDate = (day: string) => format(new Date(`${day}T12:00:00Z`), "d MMMM yyyy", { locale: sv });
export const ago = (date: Date) => Date.now() - date.getTime() < 60_000 ? "nyss" : formatDistanceToNowStrict(date, { locale: sv, addSuffix: true });

export function formatDay(day: string): string {
  if (day === today()) return "I dag";
  if (day === addDays(today(), -1)) return "I går";
  return formatDate(day);
}

export function formatDeadline(day: string): string {
  const n = daysUntil(day);
  if (n < -1) return `${-n} dagar försenad`;
  if (n === -1) return "1 dag försenad";
  if (n === 0) return "I dag";
  if (n === 1) return "I morgon";
  return n <= 14 ? `Om ${n} dagar` : formatDate(day);
}

export const formatSize = (bytes: number) =>
  bytes >= 1_000_000 ? `${(bytes / 1_000_000).toFixed(1).replace(".", ",")} MB` : `${Math.max(1, Math.round(bytes / 1000))} kB`;
