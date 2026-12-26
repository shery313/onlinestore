"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { changeDiscount } from "@/modules/cart-checkout/discounts";
export async function save(form: FormData) {
  const result = await changeDiscount(form);
  if (!result) redirect("/admin");
  if (result === "ok") revalidatePath("/", "layout");
  redirect("/admin/discounts?result=" + result);
}
