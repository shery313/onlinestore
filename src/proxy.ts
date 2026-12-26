import { securityHeaders, protect } from "./lib/security-headers";
import { NextResponse, type NextRequest } from "next/server";
import { sessionClient } from "./lib/supabase/customer";
import { currentCustomer } from "./modules/identity/session";

export async function proxy(request: NextRequest) {
  // Discard all caller-provided IDs, including those on Server Action POSTs.
  const trace = crypto.randomUUID();
  const { nonce, csp } = securityHeaders();
  request.headers.set("x-nonce", nonce);
  request.headers.set("Content-Security-Policy", csp);
  request.headers.set("x-request-id", trace);
  let response = NextResponse.next({ request });
  const section = request.nextUrl.pathname.split("/")[1];
  if (section !== "admin" && section !== "account") {
    protect(response.headers, trace, csp);
    return response;
  }
  const client = sessionClient(
    {
      getAll: () => request.cookies.getAll(),
      setAll(changes, headers) {
        for (const { name, value } of changes) request.cookies.set(name, value);
        const next = NextResponse.next({ request });
        for (const cookie of response.cookies.getAll())
          next.cookies.set(cookie);
        for (const { name, value, options } of changes)
          next.cookies.set(name, value, options);
        for (const [key, value] of Object.entries(headers))
          next.headers.set(key, value);
        response = next;
      },
    },
    section === "admin" ? "staff" : "customer",
    trace,
  );
  if (client) await currentCustomer(client.auth);
  protect(response.headers, trace, csp);
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}
export const config = {
  matcher: [
    "/account/:path*",
    "/admin/:path*",
    "/api/:path*",
    "/",
    "/checkout",
    "/cart",
    "/product",
    "/products/:path*",
    "/category/:path*",
    "/search",
    "/login",
    "/register",
    "/forgot-password",
  ],
};
