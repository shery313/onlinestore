import "server-only";
import { duration } from "../observability/telemetry";
import { createServerClient, type CookieMethodsServer } from "@supabase/ssr";
import { authSettings } from "../../modules/identity/auth-settings";

export function customerClient(cookies: CookieMethodsServer, trace?: string) {
  return sessionClient(cookies, "customer", trace);
}

export function sessionClient(
  cookies: CookieMethodsServer,
  scope: "customer" | "staff",
  trace?: string,
) {
  const config = authSettings(process.env);
  if (!config) return null;
  const client = createServerClient(config.url, config.publishableKey, {
    cookieOptions: {
      name: scope === "staff" ? "store-staff" : "store-customer",
      path: scope === "staff" ? "/admin" : "/",
      httpOnly: true,
      sameSite: "lax",
      secure: config.appOrigin.startsWith("https:"),
    },
    cookies,
    global: {
      headers: trace ? { "x-request-id": trace } : {},
      fetch: async (url, init) => {
        const start = performance.now();
        let status = 0;
        try {
          const response = await fetch(url, { ...init, cache: "no-store" });
          status = response.status;
          return response;
        } finally {
          if (trace) duration("supabase", trace, start, status);
        }
      },
    },
  });
  return { auth: client.auth, db: client, appOrigin: config.appOrigin };
}
