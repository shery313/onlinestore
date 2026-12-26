import "server-only";
import { z } from "zod";
import { headers } from "next/headers";
import { requestSession } from "@/lib/supabase/request";
import { hasStaffPermission } from "@/modules/identity/staff";
import { en } from "@/lib/en";

const status = z.enum(
  Object.keys(en.orderStatus) as [
    keyof typeof en.orderStatus,
    ...(keyof typeof en.orderStatus)[],
  ],
);
type Status = z.infer<typeof status>;
export const transitions: Record<Status, Status[]> = {
  pending_confirmation: ["confirmed", "cancelled"],
  confirmed: ["processing", "cancelled"],
  processing: ["packed", "cancelled"],
  packed: ["shipped", "cancelled"],
  shipped: ["delivered", "delivery_failed", "return_to_origin"],
  delivery_failed: ["return_to_origin"],
  return_to_origin: [],
  returned: [],
  delivered: [],
  cancelled: [],
};
export const orderReference = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[0-9A-F]{16}$/);
const ref = orderReference;
const money = z.int().nonnegative();
const summary = z.object({
  order_number: ref,
  status,
  total_minor: money,
  created_at: z.iso.datetime({ offset: true }),
});
const detail = summary.extend({
  shipping: money,
  method: z.string().nullable(),
  subtotal: money,
  discount: money,
  tax: money,
  address: z.object({
    name: z.string(),
    phone: z.string(),
    street: z.string(),
    city: z.string(),
    region: z.string(),
    notes: z.string().nullable(),
  }),
  items: z
    .array(
      z.object({
        sku: z.string(),
        title: z.string(),
        quantity: z.int().positive(),
        price: money,
        total: money,
      }),
    )
    .min(1)
    .max(200),
  history: z
    .array(
      z.object({
        status,
        reason: z.string(),
        at: z.iso.datetime({ offset: true }),
      }),
    )
    .max(10),
  shipment: z
    .object({
      courier: z.string(),
      code: z.string(),
      url: z.string().nullable(),
    })
    .nullable(),
});
export async function orderAccess(mode: "read" | "write") {
  const session = await requestSession(mode, "staff");
  if (
    !session ||
    (mode === "write" && (await headers()).get("origin") !== session.appOrigin)
  )
    return null;
  const { db } = session;
  if (
    !(await hasStaffPermission(db, "admin.access")) ||
    !(await hasStaffPermission(db, "orders.read"))
  )
    return null;
  return db;
}
export async function staffOrders(
  input: Record<string, string | string[] | undefined>,
) {
  const db = await orderAccess("read");
  if (!db) return null;
  const params = z
    .object({
      ref: ref.or(z.literal("")).optional(),
      state: status.or(z.literal("")).optional(),
      page: z
        .string()
        .regex(/^[1-9]\d{0,4}$/)
        .default("1"),
    })
    .safeParse(input);
  if (!params.success) return "missing";
  const { ref: number, state } = params.data,
    page = Number(params.data.page);
  const { data, error } = await db.rpc("staff_orders", {
    ref: number || null,
    state_filter: state || null,
    page_no: page,
  });
  if (error) return "failed";
  if (number) {
    if (!data) return "missing";
    const order = detail.safeParse(data);
    if (!order.success || order.data.order_number !== number) return "failed";
    return {
      order: order.data,
      canWrite: await hasStaffPermission(db, "orders.fulfill"),
    };
  }
  const rows = summary.array().max(21).safeParse(data);
  return rows.success
    ? { rows: rows.data.slice(0, 20), page, state, more: rows.data.length > 20 }
    : "failed";
}
const required = z.string().trim().min(1).max(120);
const shipment = z.object({
  carrier: required,
  tracking: required,
  link: z
    .string()
    .trim()
    .max(500)
    .regex(/^https:\/\/[A-Za-z0-9.-]+\.[A-Za-z]{2,}(\/[^\s]*)?$/)
    .pipe(z.url())
    .or(z.literal(""))
    .transform((v) => v || null),
});
export async function fulfill(form: FormData) {
  const db = await orderAccess("write");
  if (!db || !(await hasStaffPermission(db, "orders.fulfill"))) return null;
  const raw = Object.fromEntries(form);
  const command = z
    .object({
      ref,
      expected: status,
      target: status,
      note: z.string().trim().min(1).max(260),
    })
    .safeParse(raw);
  if (!command.success) return { error: true };
  const { ref: number, expected, target } = command.data;
  const ship = target === "shipped" ? shipment.safeParse(raw) : null;
  if (!transitions[expected].includes(target) || (ship && !ship.success))
    return { ref: number, error: true };
  const { data, error } = await db.rpc("fulfill_order", {
    ...command.data,
    ...ship?.data,
  });
  return { ref: number, error: Boolean(error) || data !== "ok" };
}
