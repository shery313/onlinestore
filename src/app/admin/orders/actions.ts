"use server";
import { inspectReturn } from "@/modules/orders/returns";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { fulfill } from "@/modules/orders/fulfillment";
export async function transition(form: FormData) {
  const result = await fulfill(form);
  if (!result) redirect("/admin");
  revalidatePath("/admin/orders");
  redirect(
    "/admin/orders?ref=" +
      (result.ref ?? "") +
      (result.error ? "&error=1" : "&saved=1"),
  );
}

export async function submitInspection(form: FormData) {
  const result = await inspectReturn(form);
  if (!result) redirect("/admin");
  revalidatePath("/admin/orders");
  revalidatePath("/admin/inventory");
  redirect(
    "/admin/orders?ref=" +
      result.ref +
      (result.error ? "&inspection=error" : ""),
  );
}
