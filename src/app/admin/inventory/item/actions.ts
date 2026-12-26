"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { adjustInventory } from "@/modules/inventory/adjustments";

export async function submitAdjustment(form: FormData) {
  const outcome = await adjustInventory(form);
  if (!outcome) redirect("/admin");
  if (!outcome.item) redirect("/admin/inventory");
  revalidatePath("/admin/inventory", "page");
  revalidatePath("/admin/inventory/item");
  redirect(
    "/admin/inventory/item?" +
      new URLSearchParams({ variant: outcome.item, result: outcome.result }),
  );
}
