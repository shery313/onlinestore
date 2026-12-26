import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

const money = z.int().nonnegative();
const reference = z.string().regex(/^[0-9A-F]{16}$/);
const event = z.object({
  status: z.enum([
    "pending_confirmation",
    "confirmed",
    "processing",
    "packed",
    "shipped",
    "delivered",
    "delivery_failed",
    "return_to_origin",
    "returned",
    "cancelled",
  ]),
  created_at: z.iso.datetime({ offset: true }),
});
const summary = event.extend({ order_number: reference, total_minor: money });
export type OrderSummary = z.infer<typeof summary>;
const details = summary.extend({
  subtotal_minor: money,
  discount_minor: money,
  tax_minor: money,
  shipping_minor: money,
});
const receipt = z.object({
  items: z
    .array(
      z.object({
        title: z.string(),
        sku: z.string(),
        quantity: z.int().positive(),
        unit_price_minor: money,
        line_total_minor: money,
      }),
    )
    .min(1)
    .max(200),
  address: z.object({
    recipient_name: z.string(),
    address_line: z.string(),
    city: z.string(),
    region: z.string(),
  }),
  history: z.array(event).min(1).max(10),
  shipments: z
    .array(
      z.object({
        courier: z.string(),
        tracking_code: z.string(),
        tracking_url: z
          .url({ protocol: /^https$/ })
          .nullish()
          .catch(null),
      }),
    )
    .max(50),
});
const fields = "order_number,status,total_minor,created_at";
export function customerOrders(db: SupabaseClient, owner: string) {
  const owned = (columns: string) =>
    db.from("orders").select(columns).eq("customer_id", owner);
  const newest = () =>
    owned(fields)
      .order("created_at", { ascending: false })
      .order("order_number", { ascending: false });
  return {
    async recent() {
      const { data, error } = await newest().limit(3);
      const rows = summary.array().max(3).safeParse(data);
      return error || !rows.success ? null : rows.data;
    },
    async list(input: unknown) {
      const page =
        typeof input === "string" && /^[1-9]\d{0,5}$/.test(input)
          ? Number(input)
          : 1;
      const start = (page - 1) * 10;
      const { data, error } = await newest().range(start, start + 10);
      const rows = summary.array().max(11).safeParse(data);
      if (error || !rows.success) return null;
      return {
        page,
        rows: rows.data.slice(0, 10),
        more: rows.data.length > 10,
      };
    },
    async detail(number: string) {
      if (!reference.safeParse(number).success) return null;
      const { data, error } = await owned(
        fields + ",subtotal_minor,discount_minor,tax_minor,shipping_minor",
      )
        .eq("order_number", number)
        .maybeSingle();
      if (error) return "failed";
      if (!data) return null;
      const order = details.safeParse(data);
      if (!order.success || order.data.order_number !== number) return "failed";
      const related = (table: string, columns: string) =>
        db.from(table).select(columns).eq("order_number", number);
      const [items, address, history, shipments] = await Promise.all([
        related(
          "order_items",
          "title,sku,quantity,unit_price_minor,line_total_minor",
        )
          .order("sku")
          .limit(201),
        related(
          "order_addresses",
          "recipient_name,address_line,city,region",
        ).single(),
        related("order_status_history", "status,created_at")
          .order("created_at")
          .limit(11),
        related("shipments", "courier,tracking_code,tracking_url")
          .order("created_at")
          .limit(51),
      ]);
      if (items.error || address.error || history.error || shipments.error)
        return "failed";
      const parsed = receipt.safeParse({
        items: items.data,
        address: address.data,
        history: history.data,
        shipments: shipments.data,
      });
      if (
        !parsed.success ||
        parsed.data.history.at(-1)?.status !== order.data.status
      )
        return "failed";
      return { ...order.data, ...parsed.data };
    },
  };
}
