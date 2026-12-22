// Tar bort den lokala demodatabasen. Ny exempeldata skapas vid nästa start.
import { rm } from "node:fs/promises";

if (process.env.DEMO_MODE === "false") {
  console.error("DEMO_MODE=false: ingen data har tagits bort.");
  process.exit(1);
}
await rm(new URL("../.data", import.meta.url), { recursive: true, force: true });
console.log("Demodatan är borttagen. Starta om appen med npm run dev.");
