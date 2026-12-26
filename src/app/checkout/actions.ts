"use server";
import { checkout, type CheckoutState } from "@/modules/cart-checkout/checkout";
export async function submitCheckout(_previous: CheckoutState, form: FormData) {
  return checkout(form);
}
