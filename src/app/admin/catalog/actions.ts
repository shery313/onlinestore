"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { saveCatalog } from "@/modules/catalog/admin";
export async function save(form: FormData) {
  const outcome = await saveCatalog(form);
  if (!outcome) redirect("/admin");
  const query = new URLSearchParams({ result: outcome.result });
  if (outcome.item) query.set("item", outcome.item);
  if (outcome.result === "ok")
    for (const path of [
      "/admin/catalog",
      "/admin/inventory",
      "/",
      "/product",
      "/search",
    ])
      revalidatePath(path);
  redirect("/admin/catalog?" + query);
}
