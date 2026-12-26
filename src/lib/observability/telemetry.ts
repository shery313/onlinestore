// Shared by the Next server and the dedicated Node worker. Never pass raw errors
// or request objects to a transport. Only the fields below can cross the boundary.
import { z } from "zod";
const scopes = z.enum([
  "admin",
  "account",
  "storefront",
  "search",
  "checkout",
  "supabase",
  "worker",
  "other",
]);
export type Scope = z.infer<typeof scopes>;
const codes = z.enum([
  "request_failed",
  "search_unavailable",
  "checkout_unavailable",
  "worker_unavailable",
  "worker_failed",
  "worker_missing",
  "worker_stale",
  "queue_delayed",
  "jobs_stopped",
  "repeated_failures",
  "monitor_unavailable",
]);
export type Incident = z.infer<typeof codes>;
const id = z.uuidv4();
export function requestId(value: unknown) {
  return id.safeParse(value).data ?? crypto.randomUUID();
}
export function scopeFor(path: string): Scope {
  const first = path.split(/[?#]/, 1)[0].split("/")[1];
  if (first === "account" || first === "admin" || first === "checkout")
    return first;
  if (first === "api" && path.split(/[?#]/, 1)[0] === "/api/search")
    return "search";
  return [
    "",
    "product",
    "search",
    "cart",
    "login",
    "register",
    "forgot-password",
  ].includes(first)
    ? "storefront"
    : "other";
}
export function sample(trace: string) {
  const rate = Number(process.env.TRACE_SAMPLE_RATE ?? "0.05");
  return (
    id.safeParse(trace).success &&
    rate >= 0 &&
    rate <= 1 &&
    parseInt(trace.slice(0, 8), 16) / 4294967296 < rate
  );
}
export function duration(
  scope: Scope,
  trace: string,
  start: number,
  status: number,
) {
  if (
    !sample(trace) ||
    !scopes.safeParse(scope).success ||
    !Number.isInteger(status) ||
    status < 0 ||
    status > 599
  )
    return;
  console.info(
    JSON.stringify({
      at: new Date().toISOString(),
      level: "info",
      action: "span",
      scope,
      requestId: trace,
      status,
      durationMs: Math.round(Math.max(0, performance.now() - start)),
    }),
  );
}
function endpoint() {
  if (process.env.SENTRY_ENABLED !== "true") return null;
  const dsn = new URL(process.env.SENTRY_DSN ?? "");
  if (
    dsn.protocol !== "https:" ||
    !/^o\d+\.ingest(?:\.[a-z0-9-]+)?\.sentry\.io$/.test(dsn.hostname) ||
    !/^[a-f0-9]{32}$/i.test(dsn.username) ||
    dsn.password ||
    dsn.port ||
    dsn.search ||
    dsn.hash ||
    !/^\/\d+$/.test(dsn.pathname)
  )
    throw Error();
  return {
    url: dsn.origin + "/api" + dsn.pathname + "/envelope/",
    key: dsn.username,
  };
}
export async function incident(scope: Scope, code: Incident, trace: string) {
  if (!scopes.safeParse(scope).success || !codes.safeParse(code).success)
    return;
  const correlation = requestId(trace);
  const at = new Date().toISOString();
  console.error(
    JSON.stringify({ level: "error", at, scope, code, requestId: correlation }),
  );
  try {
    const target = endpoint();
    if (!target) return;
    const event_id = crypto.randomUUID().replaceAll("-", "");
    const event = {
      event_id,
      timestamp: at,
      platform: "node",
      level: "error",
      message: code,
      fingerprint: [scope, code],
      tags: { scope, requestId: correlation },
    };
    const body =
      [{ event_id, sent_at: at }, { type: "event" }, event]
        .map((v) => JSON.stringify(v))
        .join("\n") + "\n";
    const result = await fetch(target.url, {
      method: "POST",
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(1500),
      headers: {
        "Content-Type": "application/x-sentry-envelope",
        "X-Sentry-Auth": "Sentry sentry_version=7, sentry_key=" + target.key,
      },
      body,
    });
    if (!result.ok) throw Error();
  } catch {
    console.error(
      JSON.stringify({
        level: "error",
        at,
        code: "monitor_delivery_failed",
        requestId: correlation,
      }),
    );
  }
}
