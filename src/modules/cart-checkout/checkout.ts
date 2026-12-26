import "server-only";
import { requestId, duration } from "@/lib/observability/telemetry";
import { reportAfterResponse } from "@/lib/observability/report";
import { headers } from "next/headers";
import { z } from "zod";
import { requestCustomer } from "../../lib/supabase/request";
import { cartIdentity } from "./cart";
import { couponCode } from "./coupon";

const text = (n: number) => z.string().trim().min(1).max(n);
const address = z.object({
  recipient_name: text(120),
  phone: text(32)
    .regex(/^\+?[0-9 ()-]+$/)
    .refine((s) => /^[0-9]{7,15}$/.test(s.replace(/\D/g, ""))),
  address_line: text(500),
  city: text(120),
  region: text(120),
  email: z
    .string()
    .trim()
    .max(254)
    .pipe(z.email().or(z.literal(""))),
  notes: z.string().trim().max(500),
});
const hash = z.string().regex(/^[a-f0-9]{64}$/);
const money = z.int().nonnegative();
const review = z
  .object({
    quote: hash,
    method: text(100),
    subtotal: money,
    discount: money.default(0),
    coupon: couponCode.nullable().default(null),
    fee: money,
    total: money,
    items: z
      .array(
        z.object({
          title: text(200),
          sku: text(80),
          price: money,
          quantity: z.int().min(1).max(99),
        }),
      )
      .min(1)
      .max(30),
  })
  .refine(
    ({ subtotal, coupon, discount, total, fee, items }) =>
      (coupon !== null) === discount > 0 &&
      discount <= subtotal &&
      total === subtotal - discount + fee &&
      items.reduce((sum, item) => sum + item.quantity * item.price, 0) ===
        subtotal,
  );
const receipt = z.object({
  reference: z.string().regex(/^[A-F0-9]{16}$/),
  status: z.string(),
});
const failure = z.object({
  error: z.enum([
    "invalid",
    "cart",
    "coupon",
    "zone",
    "limit",
    "changed",
    "limited",
    "failed",
  ]),
});
export type CheckoutState = {
  requestId?: string;
  delivery?: z.infer<typeof address>;
  review?: z.infer<typeof review>;
  receipt?: z.infer<typeof receipt>;
  error?: z.infer<typeof failure>["error"];
};
// This fixture is available only to the disposable loopback preview.
export function previewDelivery(env: Record<string, string | undefined>) {
  if (
    env.APP_BASE_URL !== "http://127.0.0.1:3224" ||
    env.NEXT_PUBLIC_SUPABASE_URL !== "http://127.0.0.1:3225" ||
    !env.LOCAL_PREVIEW_DELIVERY
  )
    return;
  try {
    return address.safeParse(JSON.parse(env.LOCAL_PREVIEW_DELIVERY)).data;
  } catch {
    return;
  }
}
export async function checkout(form: FormData): Promise<CheckoutState> {
  const raw = Object.fromEntries(form);
  const input = address.safeParse(raw);
  const id = z.uuid().safeParse(raw.request_id);
  const action = z.enum(["review", "place", "edit"]).safeParse(raw.action_type);
  if (!input.success || !id.success || !action.success)
    return { error: "invalid" };
  const delivery = input.data;
  if (action.data === "edit") return { delivery };
  const quote = action.data === "place" ? hash.safeParse(raw.quote) : null;
  if (quote && !quote.success) return { error: "invalid", delivery };
  const client = await requestCustomer("write");
  const requestHeaders = await headers();
  if (!client || requestHeaders.get("origin") !== client.appOrigin)
    return { error: "failed" };
  const session = await cartIdentity(client);
  if (!session || (!session.signedIn && !session.token))
    return { error: "cart" };
  const trace = requestId(requestHeaders.get("x-request-id"));
  const started = performance.now();
  const unavailable = (): CheckoutState => {
    duration("checkout", trace, started, 503);
    reportAfterResponse("checkout", "checkout_unavailable", trace);
    return { error: "failed", delivery };
  };
  const { data, error } = await client.db.rpc("cod_checkout", {
    guest_token: session.token,
    request_id: id.data,
    delivery,
    accepted_quote: quote?.data ?? null,
  });
  if (error) return unavailable();
  const fail = failure.safeParse(data);
  if (fail.success) {
    if (fail.data.error === "failed") return unavailable();
    duration("checkout", trace, started, 400);
    return { ...fail.data, delivery };
  }
  if (quote) {
    const placed = receipt.safeParse(data);
    if (placed.success) {
      duration("checkout", trace, started, 200);
      return { receipt: placed.data };
    }
  } else {
    const checked = review.safeParse(data);
    if (checked.success) {
      duration("checkout", trace, started, 200);
      return { requestId: id.data, review: checked.data, delivery };
    }
  }
  return unavailable();
}
