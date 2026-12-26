"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { moderate } from "@/modules/reviews/service";
export async function decide(form: FormData) {
  const result = await moderate(form).catch(() => "failed");
  if (!result) redirect("/admin");
  if (result === "ok") {
    revalidatePath("/products/[slug]", "page");
    revalidatePath("/admin/reviews");
  }
  redirect("/admin/reviews?result=" + result);
}
