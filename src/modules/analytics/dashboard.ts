import "server-only";
import { z } from "zod";
import { en } from "@/lib/en";
import { requestSession } from "@/lib/supabase/request";
import { hasStaffPermission } from "@/modules/identity/staff";

export type Stage = keyof typeof en.orderStatus;
export const stages = Object.keys(en.orderStatus) as [Stage, ...Stage[]];
const count = z.int().nonnegative();
const amount = z
  .string()
  .regex(/^\d+$/)
  .transform((v) => BigInt(v));
const snapshot = z
  .strictObject({
    as_of: z.iso.datetime({ offset: true }),
    stages: z.partialRecord(z.enum(stages), count).optional(),
    cod: z
      .strictObject({ pending: amount, outstanding: amount, mismatches: count })
      .optional(),
    stock: z
      .strictObject({
        count,
        items: z
          .array(
            z
              .strictObject({
                variant_id: z.uuid(),
                sku: z.string().min(1),
                available: count,
                threshold: count,
              })
              .refine((i) => i.available <= i.threshold),
          )
          .max(5),
      })
      .refine((v) => v.items.length === Math.min(5, v.count))
      .optional(),
  })
  .refine((v) => !v.cod || !!v.stages);
export type Snapshot = z.infer<typeof snapshot>;
export async function readDashboard() {
  const client = await requestSession("read", "staff");
  if (!client || !(await hasStaffPermission(client.db, "admin.access")))
    return {
      configured: !!client,
      approved: false,
      orders: false,
      cod: false,
      inventory: false,
      metrics: null,
    };
  const { db } = client;
  const [{ data, error }, catalog, jobs, discounts, reviews] =
    await Promise.all([
      db.rpc("operations_dashboard"),
      hasStaffPermission(db, "catalog.manage"),
      hasStaffPermission(db, "jobs.read"),
      hasStaffPermission(db, "discounts.manage"),
      hasStaffPermission(db, "reviews.manage"),
    ]);
  const result = snapshot.safeParse(data);
  if (!error && result.success) {
    const metrics = result.data;
    return {
      configured: true,
      approved: true,
      reviews,
      discounts,
      catalog,
      jobs,
      orders: !!metrics.stages,
      cod: !!metrics.cod,
      inventory: !!metrics.stock,
      metrics,
    };
  }
  // Preserve independently authorized navigation during a reporting outage.
  const [orders, cod, inventory] = await Promise.all(
    ["orders.read", "cod.read", "inventory.read"].map((p) =>
      hasStaffPermission(db, p),
    ),
  );
  return {
    configured: true,
    approved: true,
    reviews,
    discounts,
    catalog,
    jobs,
    orders,
    cod: orders && cod,
    inventory,
    metrics: null,
  };
}
