import "server-only";
import { headers } from "next/headers";
import { z } from "zod";
import { requestSession } from "@/lib/supabase/request";
import { hasStaffPermission } from "@/modules/identity/staff";

const size = 20;
const counts = z
  .array(
    z
      .object({
        variant_id: z.uuid(),
        product_variants: z.object({ sku: z.string().min(1) }),
        on_hand_qty: z.int().nonnegative(),
        reserved_qty: z.int().nonnegative(),
        available_qty: z.int().nonnegative(),
        low_stock_threshold: z.int().nonnegative().nullable(),
      })
      .refine(
        (row) => row.available_qty === row.on_hand_qty - row.reserved_qty,
      ),
  )
  .max(size + 1);

export async function inventoryAccess(mode: "read" | "write") {
  const session = await requestSession(mode, "staff");
  if (
    !session ||
    (mode === "write" &&
      (await headers()).get("origin") !== session.appOrigin) ||
    !(await hasStaffPermission(session.db, "admin.access")) ||
    !(await hasStaffPermission(session.db, "inventory.read"))
  )
    return null;
  return session;
}
export async function readInventory(value: unknown) {
  const session = await inventoryAccess("read");
  if (!session) return null;
  const page =
    typeof value === "string" && /^[1-9]\d{0,5}$/.test(value)
      ? Number(value)
      : 1;
  const offset = (page - 1) * size;
  const { data, error } = await session.db
    .from("stock_balances")
    .select(
      "variant_id,on_hand_qty,reserved_qty,available_qty,low_stock_threshold,product_variants!inner(sku)",
    )
    .order("variant_id")
    .range(offset, offset + size);
  const parsed = counts.safeParse(data);
  if (error || !parsed.success) return { failed: true as const };
  return {
    failed: false as const,
    page,
    rows: parsed.data.slice(0, size),
    more: parsed.data.length > size,
  };
}
