import { Shell } from "@/components/layout/shell";
import { requirePortalUser } from "@/lib/session";

export default async function PortalLayout({ children }: { children: React.ReactNode }) {
  return <Shell user={await requirePortalUser()} area="portal">{children}</Shell>;
}
