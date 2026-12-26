import "server-only";
import { cookies, headers } from "next/headers";
import { z } from "zod";
import { requestCustomer, requestSession } from "@/lib/supabase/request";
import { customerClient } from "@/lib/supabase/customer";
import { currentCustomer } from "@/modules/identity/session";
import { hasStaffPermission } from "@/modules/identity/staff";
const slug = z
  .string()
  .max(160)
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);
const rating = z.int().min(1).max(5);
const review = z.object({
  id: z.uuid(),
  body: z.string().min(10).max(800),
  rating,
  created_at: z.iso.datetime({ offset: true }),
});
const page = z.object({
  count: z.int().nonnegative(),
  average: z.number().min(1).max(5).nullable(),
  rows: review.array().max(5),
});
export async function publicReviews(item: string, pageNo: number) {
  const db = customerClient({ getAll: () => [], setAll: () => {} })?.db;
  if (
    !db ||
    !slug.safeParse(item).success ||
    !Number.isInteger(pageNo) ||
    pageNo < 1 ||
    pageNo > 10000
  )
    return null;
  const { data, error } = await db
    .rpc("product_reviews", { item, page_no: pageNo })
    .abortSignal(AbortSignal.timeout(1800))
    .retry(false);
  return error ? null : (page.safeParse(data).data ?? null);
}
export async function signedIn() {
  if (
    !(await cookies())
      .getAll()
      .some((c) => /^store-customer(?:\.\d+)?$/.test(c.name))
  )
    return false;
  const client = await requestCustomer("read");
  return !!client && !!(await currentCustomer(client.auth));
}
const customerCommand = z.discriminatedUnion("op", [
  z.object({
    op: z.literal("submit"),
    item: slug,
    stars: z
      .string()
      .regex(/^[1-5]$/)
      .transform(Number),
    comment_text: z
      .string()
      .max(800)
      .transform((s) => s.trim().replace(/\s+/g, " "))
      .pipe(z.string().min(10)),
  }),
  z.object({ op: z.literal("report"), item: slug, review_key: z.uuid() }),
]);
const outcomes = z.enum([
  "submitted",
  "reported",
  "unverified",
  "duplicate",
  "limited",
  "invalid",
]);
export async function sendReview(form: FormData) {
  const client = await requestCustomer("write");
  if (
    !client ||
    (await headers()).get("origin") !== client.appOrigin ||
    !(await currentCustomer(client.auth))
  )
    return "denied";
  const args = customerCommand.safeParse(Object.fromEntries(form));
  if (!args.success) return "invalid";
  const { data, error } = await client.db.rpc("customer_review", args.data);
  return error ? "failed" : (outcomes.safeParse(data).data ?? "failed");
}
async function moderator(write: boolean) {
  const session = await requestSession(write ? "write" : "read", "staff");
  if (
    !session ||
    (write && (await headers()).get("origin") !== session.appOrigin) ||
    !(await hasStaffPermission(session.db, "admin.access")) ||
    !(await hasStaffPermission(session.db, "reviews.manage"))
  )
    return null;
  return session.db;
}
const status = z.enum(["pending", "reported"]);
const queue = z.array(review.extend({ status, title: z.string() })).max(20);
export async function reviewQueue() {
  const db = await moderator(false);
  if (!db) return null;
  const { data, error } = await db.rpc("moderate_reviews", { op: "queue" });
  const parsed = queue.safeParse(data);
  return error || !parsed.success ? "failed" : parsed.data;
}
const decision = z.object({
  op: z.enum(["approved", "rejected"]),
  expected: status,
  review_key: z.uuid(),
});
export async function moderate(form: FormData) {
  const db = await moderator(true);
  if (!db) return null;
  const args = decision.safeParse(Object.fromEntries(form));
  if (!args.success) return "failed";
  const { data, error } = await db.rpc("moderate_reviews", args.data);
  return !error && (data === "ok" || data === "stale") ? data : "failed";
}
