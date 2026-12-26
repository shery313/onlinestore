"use server";
import { promotions } from "@/modules/cart-checkout/promotions";
import { cartCoupon } from "@/modules/cart-checkout/coupon";
import { revalidatePath } from "next/cache";
import { cart, subtotal } from "@/modules/cart-checkout/cart";
import { variantPhotos, savedCards } from "@/modules/catalog/read";
import { preferences } from "@/modules/catalog/wishlist";

export async function updateSaved(input: unknown, scope: string) {
  if (input === undefined) return null;
  const result = await preferences(input, scope);
  if (result) revalidatePath("/", "layout");
  return result;
}
export async function loadCards(input: string[]) {
  return savedCards(input);
}
export async function bagSnapshot(form?: FormData) {
  const result = await cart(form);
  if ("error" in result) return result;
  if (form) {
    revalidatePath("/cart");
    revalidatePath("/checkout");
  }
  const total = subtotal(result.items);
  const [photos, board, coupon] = await Promise.all([
    variantPhotos(result.items).catch(() => null),
    promotions(),
    total ? cartCoupon().catch(() => null) : null,
  ]);
  return {
    total,
    shipping:
      board?.threshold &&
      total &&
      coupon &&
      "discount" in coupon &&
      coupon.discount < total
        ? { threshold: board.threshold, total: total - coupon.discount }
        : null,
    items: result.items.map((item) => ({
      ...item,
      photo: item.sku ? (photos?.get(item.sku) ?? null) : null,
    })),
  };
}
