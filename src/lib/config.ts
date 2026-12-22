import "server-only";
import { z } from "zod";
import { AppError } from "./errors";

const schema = z.object({
  APP_NAME: z.string().default("Byggflöde"),
  APP_URL: z.url().default("http://localhost:3000"),
  DEMO_MODE: z.enum(["true", "false"]).optional(),
  DATA_DIR: z.string().default("./.data"),
  MAX_FILE_SIZE_MB: z.coerce.number().positive().max(200).default(25),
});

const env = schema.parse(process.env);

export const config = {
  appName: env.APP_NAME,
  appUrl: env.APP_URL.replace(/\/$/, ""),
  // I utveckling är demo standard. I produktion krävs ett uttryckligt val, så att en
  // felkonfigurerad driftsättning aldrig tyst öppnar demoinloggningen.
  demoMode: env.DEMO_MODE ? env.DEMO_MODE === "true" : process.env.NODE_ENV !== "production",
  dataDir: env.DATA_DIR,
  maxFileSizeMb: env.MAX_FILE_SIZE_MB,
  inboundDomain: "inkorg.byggflode.example",
  senderAddress: "bygglov@byggflode.example",
};

export function assertDemoMode(): void {
  if (!config.demoMode) {
    throw new AppError("NOT_CONFIGURED", "Skarpt läge är inte byggt ännu. Sätt DEMO_MODE=true för att köra demon.", 503);
  }
}
