"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { requestCustomer } from "@/lib/supabase/request";
import { signIn } from "@/modules/identity/sign-in";
import { endSession } from "@/modules/identity/session";

export async function login(form: FormData) {
  const origin = (await headers()).get("origin");
  const client = await requestCustomer("write");
  if (!client) redirect("/login");
  const result = await signIn(form, origin, client.appOrigin, client.auth);
  if (result !== "signed-in") redirect("/login?error=" + result);
  redirect("/account");
}

export async function logout() {
  const origin = (await headers()).get("origin");
  const client = await requestCustomer("write");
  if (!client) redirect("/login");
  const revoked = await endSession(client.auth, origin, client.appOrigin);
  if (!revoked) redirect("/account?error=logout");
  redirect("/login");
}
