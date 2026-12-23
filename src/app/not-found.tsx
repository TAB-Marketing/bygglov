import Link from "next/link";
import { config } from "@/lib/config";
import { button } from "@/components/ui/primitives";

export default function NotFound() {
  return (
    <main className="grid min-h-dvh place-items-center p-6 text-center">
      <div><h1 className="text-2xl font-semibold">Sidan finns inte</h1><p className="mt-2 mb-6 text-muted">{config.isTemporary ? "Demon saknar databas, så det du nyss skapade kan ha försvunnit. Exempelärendena finns kvar." : "Den kan ha tagits bort, eller så saknar du behörighet att se den."}</p><Link href="/" className={button("primary")}>Till översikten</Link></div>
    </main>
  );
}
