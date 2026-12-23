import "server-only";
import { z } from "zod";
import { AppError } from "./errors";

const schema = z.object({
  APP_NAME: z.string().default("Byggflöde"),
  APP_URL: z.url().default("http://localhost:3000"),
  DEMO_MODE: z.enum(["true", "false"]).optional(),
  DATABASE_URL: z.string().optional(),
  DATABASE_URL_UNPOOLED: z.string().optional(),
  DATA_DIR: z.string().optional(),
  DEMO_TEMPORARY: z.enum(["true", "false"]).optional(),
  MAX_FILE_SIZE_MB: z.coerce.number().positive().max(200).optional(),
});

const env = schema.parse(process.env);
const onVercel = process.env.VERCEL === "1";

export const config = {
  appName: env.APP_NAME,
  appUrl: env.APP_URL.replace(/\/$/, ""),
  // I utveckling är demo standard. I produktion krävs ett uttryckligt val, så att en
  // felkonfigurerad driftsättning aldrig tyst öppnar demoinloggningen.
  demoMode: env.DEMO_MODE ? env.DEMO_MODE === "true" : process.env.NODE_ENV !== "production",
  // En direkt anslutning behövs för search_path, som en transaktionspool inte behåller.
  databaseUrl: env.DATABASE_URL_UNPOOLED || env.DATABASE_URL || null,
  dataDir: env.DATA_DIR ?? "./.data",
  // På Vercel sparas ingen disk, så utan databas ligger allt i minnet och varje serverinstans har sina egna data.
  isTemporary: (onVercel || env.DEMO_TEMPORARY === "true") && !(env.DATABASE_URL_UNPOOLED || env.DATABASE_URL),
  // Vercel tar emot högst 4,5 MB per anrop.
  maxFileSizeMb: Math.min(env.MAX_FILE_SIZE_MB ?? 25, onVercel ? 4 : Infinity),
  inboundDomain: "inkorg.byggflode.example",
  senderAddress: "bygglov@byggflode.example",
};

export function assertDemoMode(): void {
  if (!config.demoMode) {
    throw new AppError("NOT_CONFIGURED", "Skarpt läge är inte byggt ännu. Sätt DEMO_MODE=true för att köra demon.", 503);
  }
}
