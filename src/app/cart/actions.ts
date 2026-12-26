"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { cart } from "@/modules/cart-checkout/cart";
import { cartCoupon, type CouponResult } from "@/modules/cart-checkout/coupon";
export async function changeCart(form: FormData) {
  const result = await cart(form);
  if ("error" in result) redirect("/cart?error=" + result.error);
  revalidatePath("/cart");
  redirect("/cart");
}

type CouponError = Extract<CouponResult, { error: string }>["error"];
export async function updateCoupon(
  _previous: CouponError | null,
  form: FormData,
): Promise<CouponError | null> {
  const result = await cartCoupon(form);
  if ("error" in result) return result.error;
  revalidatePath("/cart");
  revalidatePath("/checkout");
  return null;
}
