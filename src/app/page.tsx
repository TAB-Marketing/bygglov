import { redirect } from "next/navigation";
import { getUser } from "@/lib/session";

export default async function Home() {
  const user = await getUser();
  redirect(!user ? "/login" : user.isInternal ? "/admin" : "/dashboard");
}
