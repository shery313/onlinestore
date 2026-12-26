"use server";
import { revalidatePath } from "next/cache";
import { sendReview } from "@/modules/reviews/service";
export async function reviewAction(_: string | null, form: FormData) {
  const outcome = await sendReview(form).catch(() => "failed");
  if (outcome === "reported") revalidatePath("/products/[slug]", "page");
  return outcome;
}
