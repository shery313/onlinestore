import { cache } from "react";
import { customerClient } from "@/lib/supabase/customer";
import "server-only";
import { headers } from "next/headers";
import { z } from "zod";
import { requestCustomer } from "@/lib/supabase/request";
import { cartIdentity } from "./cart";

export const couponCode = z.string().regex(/^[A-Z0-9][A-Z0-9_-]{2,31}$/);
const command = z.discriminatedUnion("operation", [
  z.object({
    operation: z.literal("apply"),
    code: z.string().max(64).trim().toUpperCase().pipe(couponCode),
  }),
  z.object({ operation: z.literal("remove") }),
]);
const result = z.union([
  z.object({ code: couponCode, discount: z.int().positive() }),
  z.object({ code: z.null(), discount: z.literal(0) }),
  z.object({
    error: z.enum(["coupon", "cart", "limited", "invalid", "failed"]),
  }),
]);
export type CouponResult = z.infer<typeof result>;
const failed = { error: "failed" } as const;

export async function cartCoupon(form?: FormData): Promise<CouponResult> {
  const client = await requestCustomer(form ? "write" : "read");
  if (!client || (form && (await headers()).get("origin") !== client.appOrigin))
    return failed;
  const session = await cartIdentity(client);
  if (!session || (!session.signedIn && !session.token))
    return { error: "cart" };
  const input = form ? command.safeParse(Object.fromEntries(form)) : null;
  if (input && !input.success) return { error: "invalid" };
  const operation = input?.data.operation ?? "read";
  const code = input?.data.operation === "apply" ? input.data.code : null;
  const response = await client.db.rpc("cart_coupon", {
    guest_token: session.token,
    operation,
    code,
  });
  if (response.error) return failed;
  const parsed = result.safeParse(response.data);
  if (!parsed.success) return failed;
  const value = parsed.data;
  if ("code" in value && operation !== "read" && value.code !== code)
    return failed;
  return value;
}

// Promotional copy is exclusive to the local garment fixture. Only SQL sets the discount.
const preview = z.object({
  code: couponCode,
  amountMinor: z.int().positive(),
  minimumMinor: z.int().positive(),
});
export type PreviewCoupon = z.infer<typeof preview>;
export function previewCoupon(env: Record<string, string | undefined>) {
  if (
    env.APP_BASE_URL !== "http://127.0.0.1:3224" ||
    env.NEXT_PUBLIC_SUPABASE_URL !== "http://127.0.0.1:3225" ||
    !env.LOCAL_PREVIEW_COUPON
  )
    return;
  try {
    return preview.safeParse(JSON.parse(env.LOCAL_PREVIEW_COUPON)).data;
  } catch {
    return;
  }
}

export const currentOffer = cache(async () => {
  const sample = previewCoupon(process.env);
  if (sample) return { ...sample, sample: true };
  try {
    const db = customerClient({ getAll: () => [], setAll: () => {} })?.db;
    if (!db) return;
    const { data, error } = await db
      .rpc("current_offer")
      .abortSignal(AbortSignal.timeout(1500));
    const parsed = preview.safeParse(data);
    if (!error && parsed.success) return { ...parsed.data, sample: false };
  } catch {
    return;
  }
});
