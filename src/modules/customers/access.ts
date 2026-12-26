import "server-only";
import { redirect } from "next/navigation";
import { requestCustomer } from "@/lib/supabase/request";
import { currentCustomer } from "@/modules/identity/session";
import { customerRecords } from "./repository";
import { customerOrders } from "@/modules/orders/read";

export async function requireCustomer(mode: "read" | "write") {
  const client = await requestCustomer(mode);
  if (!client) redirect("/login");
  const user = await currentCustomer(client.auth);
  if (!user) redirect("/login");
  return {
    user,
    appOrigin: client.appOrigin,
    records: customerRecords(client.db, user.id),
    orders: customerOrders(client.db, user.id),
  };
}
