import "server-only";
import { requestId } from "../observability/telemetry";
import { cookies, headers } from "next/headers";
import { sessionClient } from "./customer";

export async function requestCustomer(mode: "read" | "write") {
  return requestSession(mode, "customer");
}

export async function requestSession(
  mode: "read" | "write",
  scope: "customer" | "staff",
) {
  const jar = await cookies();
  return sessionClient(
    {
      getAll: () => jar.getAll(),
      setAll(changes) {
        // Proxy persists refreshed cookies for the read-only Server Component.
        if (mode === "read") return;
        for (const { name, value, options } of changes)
          jar.set(name, value, options);
      },
    },
    scope,
    requestId((await headers()).get("x-request-id")),
  );
}
