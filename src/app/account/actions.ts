"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireCustomer } from "@/modules/customers/access";
import { parseDetails, type SaveError } from "@/modules/customers/details";

export async function saveDetails(
  _previous: SaveError | null,
  form: FormData,
): Promise<SaveError> {
  const { records, appOrigin } = await requireCustomer("write");
  if ((await headers()).get("origin") !== appOrigin)
    return { message: "saveFailed" };
  const parsed = parseDetails(form);
  if (!parsed?.success) {
    const field = parsed?.error.issues[0]?.path[0];
    return typeof field === "string" &&
      !["id", "kind", "version"].includes(field)
      ? { message: "invalidField", field }
      : { message: "saveFailed" };
  }
  const status = await records.save(parsed.data);
  if (status !== "saved") return { message: status };
  revalidatePath("/account", "layout");
  redirect(
    parsed.data.kind === "profile"
      ? "/account?saved=1"
      : "/account/addresses?saved=1",
  );
}
