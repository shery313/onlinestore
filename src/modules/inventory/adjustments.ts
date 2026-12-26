import "server-only";
import { z } from "zod";
import { hasStaffPermission } from "@/modules/identity/staff";
import { inventoryAccess } from "./read";

const version = z
  .string()
  .regex(/^(0|[1-9]\d{0,18})$/)
  .refine((v) => v.length < 19 || v <= "9223372036854775807");
const count = z.int().nonnegative();
const history = z
  .object({
    sku: z.string().min(1),
    version,
    on_hand: count,
    reserved: count,
    threshold: count.nullable(),
    entries: z
      .array(
        z.object({
          id: z.uuid(),
          at: z.iso.datetime({ offset: true }),
          kind: z.enum([
            "receipt",
            "correction",
            "threshold",
            "reserve",
            "release",
            "dispatch",
          ]),
          delta: z.int(),
          reserved: z.int(),
          reference: z.string().uuid(),
          actor_id: z.uuid().nullable(),
          reason: z.string().nullable(),
          before: count.nullable(),
          threshold: count.nullable(),
        }),
      )
      .max(21),
  })
  .refine((v) => v.reserved <= v.on_hand);
export async function inventoryHistory(
  input: Record<string, string | string[] | undefined>,
) {
  const session = await inventoryAccess("read");
  if (!session) return null;
  const query = z
    .object({
      variant: z.uuid(),
      page: z
        .string()
        .regex(/^[1-9]\d{0,4}$/)
        .default("1"),
    })
    .safeParse(input);
  if (!query.success) return "missing";
  const { variant, page } = query.data;
  const { db } = session;
  const { data, error } = await db.rpc("inventory_history", {
    item: variant,
    page_no: Number(page),
  });
  if (error) return "failed";
  if (data === null) return "missing";
  const parsed = history.safeParse(data);
  if (!parsed.success) return "failed";
  return {
    ...parsed.data,
    variant,
    page: Number(page),
    canAdjust: await hasStaffPermission(db, "inventory.adjust"),
  };
}

const command = z
  .object({
    item: z.uuid(),
    expected_version: version,
    request_key: z.uuidv4(),
    operation: z.enum(["receipt", "correction", "threshold"]),
    units: z
      .string()
      .regex(/^-?(0|[1-9]\d{0,9})$/)
      .transform(Number)
      .pipe(z.int().min(-2147483647).max(2147483647)),
    note: z.string().trim().min(1).max(300),
  })
  .refine((c) =>
    c.operation === "receipt"
      ? c.units > 0
      : c.operation === "threshold"
        ? c.units >= 0
        : c.units !== 0,
  );

export async function adjustInventory(form: FormData) {
  const session = await inventoryAccess("write");
  if (!session || !(await hasStaffPermission(session.db, "inventory.adjust")))
    return null;
  const parsed = command.safeParse(Object.fromEntries(form));
  if (!parsed.success)
    return {
      item: z.uuid().safeParse(form.get("item")).data,
      result: "invalid",
    };
  const { data, error } = await session.db.rpc("adjust_inventory", parsed.data);
  const outcome = z
    .enum(["ok", "invalid", "stale", "unchanged", "range"])
    .safeParse(data);
  return {
    item: parsed.data.item,
    result: error || !outcome.success ? "failed" : outcome.data,
  };
}
