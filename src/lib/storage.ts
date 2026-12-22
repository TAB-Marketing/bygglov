import "server-only";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { config } from "./config";

/** Privat fillagring utanför public. Filer lämnas bara ut via behörighetskontrollerade routes. */
const root = () => path.resolve(/* turbopackIgnore: true */ process.cwd(), config.dataDir, "storage");

function resolve(storagePath: string): string {
  const full = path.resolve(root(), storagePath);
  if (!full.startsWith(root() + path.sep)) throw new Error("Invalid storage path");
  return full;
}

export const storage = {
  async put(storagePath: string, bytes: Uint8Array) {
    const full = resolve(storagePath);
    await mkdir(path.dirname(full), { recursive: true });
    await writeFile(full, bytes);
  },
  get: (storagePath: string) => readFile(resolve(storagePath)),
  clear: () => rm(root(), { recursive: true, force: true }),
};
