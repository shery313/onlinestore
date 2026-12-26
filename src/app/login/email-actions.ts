"use server";

import { headers } from "next/headers";
import { customerClient } from "@/lib/supabase/customer";
import {
  emailFlow,
  type Flow,
  type Outcome,
} from "@/modules/identity/email-flow";

export async function submitEmail(
  flow: Flow,
  _previous: Outcome | null,
  form: FormData,
): Promise<Outcome> {
  if (process.env.CUSTOMER_EMAIL_CODES !== "enabled") return "blocked";
  // Never read or replace the customer's browser session during recovery.
  const jar = new Map<string, string>();
  const client = customerClient({
    getAll: () => Array.from(jar, ([name, value]) => ({ name, value })),
    setAll(changes) {
      for (const { name, value, options } of changes) {
        if (options.maxAge === 0) jar.delete(name);
        else jar.set(name, value);
      }
    },
  });
  if (!client) return "blocked";
  const origin = (await headers()).get("origin");
  return emailFlow(flow, form, origin, client.appOrigin, client.auth);
}
