"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import type { CookieOptions } from "@supabase/ssr";
import { sessionClient } from "@/lib/supabase/customer";
import { requestSession } from "@/lib/supabase/request";
import { authenticateStaff } from "@/modules/identity/staff";
import { endSession } from "@/modules/identity/session";

export async function staffLogin(form: FormData) {
  const origin = (await headers()).get("origin");
  // Isolate the password-only session. Commit only the final MFA cookies.
  const staged = new Map<string, { value: string; options: CookieOptions }>();
  const client = sessionClient(
    {
      getAll: () =>
        Array.from(staged, ([name, { value }]) => ({ name, value })),
      setAll(changes) {
        for (const { name, value, options } of changes) {
          if (options.maxAge === 0) staged.delete(name);
          else staged.set(name, { value, options });
        }
      },
    },
    "staff",
  );
  if (!client) redirect("/admin");
  const result = await authenticateStaff(
    client.db,
    form,
    origin,
    client.appOrigin,
  );
  if (result !== "granted") redirect("/admin?error=" + result);
  const jar = await cookies();
  for (const { name } of jar.getAll()) {
    if (/^store-staff(?:\.\d+)?$/.test(name) && !staged.has(name))
      jar.set(name, "", { path: "/admin", maxAge: 0, httpOnly: true });
  }
  for (const [name, { value, options }] of staged)
    jar.set(name, value, options);
  redirect("/admin");
}

export async function staffLogout() {
  const origin = (await headers()).get("origin");
  const client = await requestSession("write", "staff");
  if (!client) redirect("/admin");
  const ended = await endSession(client.auth, origin, client.appOrigin);
  redirect(ended ? "/admin" : "/admin?error=logout");
}
