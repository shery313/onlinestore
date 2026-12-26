import "server-only";
import { z } from "zod";
import { headers } from "next/headers";
import { requestSession } from "@/lib/supabase/request";
import { hasStaffPermission } from "@/modules/identity/staff";
import { couponCode } from "./coupon";

async function access(mode: "read" | "write") {
  const session = await requestSession(mode, "staff");
  if (
    !session ||
    (mode === "write" &&
      (await headers()).get("origin") !== session.appOrigin) ||
    !(await hasStaffPermission(session.db, "admin.access")) ||
    !(await hasStaffPermission(session.db, "discounts.manage"))
  )
    return null;
  return session.db;
}
const rows = z
  .array(
    z.object({
      code: couponCode,
      amount_minor: z.int().positive().nullable(),
      percent_off: z.int().min(1).max(99).nullish(),
      first_slug: z.string().nullish(),
      second_slug: z.string().nullish(),
      minimum_minor: z.int().positive(),
      starts_at: z.iso.datetime({ offset: true }),
      ends_at: z.iso.datetime({ offset: true }),
      uses: z.int().nonnegative(),
      max_uses: z.int().positive(),
      status: z.enum(["Live", "Scheduled", "Stopped", "Ended", "Used up"]),
    }),
  )
  .max(21);
export async function schedule(page: number) {
  const db = await access("read");
  if (!db) return null;
  const { data, error } = await db.rpc("discount_schedule", { page_no: page });
  const result = rows.safeParse(data);
  return error || !result.success ? "failed" : result.data;
}
const pkt = z.iso
  .datetime({ local: true, precision: -1 })
  .refine((v) => v.length === 16)
  .transform((v) => v + ":00+05:00");
const positive = z
  .string()
  .regex(/^[1-9]\d{0,8}$/)
  .transform(Number);
const token = z.string().trim().toUpperCase().pipe(couponCode);
const productSlug = z
  .string()
  .trim()
  .max(160)
  .regex(/^([a-z0-9]+(-[a-z0-9]+)*)?$/)
  .default("");
const command = z.discriminatedUnion("op", [
  z.object({ op: z.literal("stop"), token }),
  z.object({
    op: z.literal("delivery"),
    threshold: z.union([
      positive.transform((n) => n * 100),
      z.literal("").transform(() => null),
    ]),
  }),
  z
    .object({
      op: z.literal("schedule"),
      token,
      kind: z.enum(["fixed", "percentage"]).default("fixed"),
      first_slug: productSlug,
      second_slug: productSlug,
      amount: positive.pipe(z.number().max(99999999)),
      minimum: positive.transform((n) => n * 100),
      begins: pkt,
      expires: pkt,
      cap: positive.pipe(z.number().max(1000000)),
    })
    .refine(
      (v) =>
        (v.kind === "percentage"
          ? v.amount <= 99
          : v.minimum > v.amount * 100) &&
        v.expires > v.begins &&
        ((!v.first_slug && !v.second_slug) ||
          (!!v.first_slug &&
            !!v.second_slug &&
            v.first_slug !== v.second_slug)),
    ),
]);
export async function changeDiscount(form: FormData) {
  const db = await access("write");
  if (!db) return null;
  const parsed = command.safeParse(Object.fromEntries(form));
  if (!parsed.success) return "invalid";

  const v = parsed.data;
  const { data, error } =
    v.op === "delivery"
      ? await db.rpc("set_delivery_offer", { threshold: v.threshold })
      : v.op === "stop"
        ? await db.rpc("change_discount", v)
        : v.kind === "fixed" && !v.first_slug
          ? await db.rpc("change_discount", {
              op: v.op,
              token: v.token,
              amount: v.amount * 100,
              minimum: v.minimum,
              begins: v.begins,
              expires: v.expires,
              cap: v.cap,
            })
          : await db.rpc("publish_promotion", {
              token: v.token,
              amount: v.kind === "fixed" ? v.amount * 100 : null,
              percent_off: v.kind === "percentage" ? v.amount : null,
              minimum: v.minimum,
              begins: v.begins,
              expires: v.expires,
              cap: v.cap,
              first_slug: v.first_slug || null,
              second_slug: v.second_slug || null,
            });
  return !error &&
    typeof data === "string" &&
    ["ok", "invalid", "duplicate", "stale"].includes(data)
    ? data
    : "failed";
}
