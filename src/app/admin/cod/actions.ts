"use server";
import { redirect } from "next/navigation";
import { recordCod } from "@/modules/orders/cod";
export async function submitCod(form: FormData) {
  const saved = await recordCod(form);
  if (!saved) redirect("/admin");
  redirect("/admin/cod?" + new URLSearchParams(saved));
}
