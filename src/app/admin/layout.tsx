import { Shell } from "@/components/layout/shell";
import { requireInternalUser } from "@/lib/session";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  return <Shell user={await requireInternalUser()} area="admin">{children}</Shell>;
}
