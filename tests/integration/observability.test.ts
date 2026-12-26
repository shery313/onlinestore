import { NextRequest } from "next/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { GET } from "../../src/app/api/search/route";
import { proxy } from "../../src/proxy";
import { onRequestError } from "../../src/instrumentation";
import {
  duration,
  incident,
  sample,
  scopeFor,
} from "../../src/lib/observability/telemetry";
import { evaluate, signals } from "../../src/modules/notifications/signals";
vi.mock("server-only", () => ({}));
const id = "33333333-3333-4333-8333-333333333333";
const request = vi.fn();
const error = vi.fn(),
  info = vi.fn();
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("fetch", request);
  vi.spyOn(console, "error").mockImplementation(error);
  vi.spyOn(console, "info").mockImplementation(info);
  vi.stubEnv("SENTRY_ENABLED", "false");
  vi.stubEnv("TRACE_SAMPLE_RATE", "1");
  vi.stubEnv("APP_BASE_URL", "https://store.example.invalid");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://db.example.invalid");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_fixture");
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
test("proxy replaces caller IDs and carries a fresh UUID to API and Supabase", async () => {
  const input = new NextRequest(
    "https://store.example.invalid/api/search?q=sensitive",
    { headers: { "x-request-id": id } },
  );
  const response = await proxy(input);
  const trace = response.headers.get("x-request-id");
  expect(trace).toBeTruthy();
  expect(trace).not.toBe(id);
  expect(response.headers.get("x-middleware-request-x-request-id")).toBe(trace);
  request.mockImplementation(async () => Response.json([]));
  const result = await GET(input);
  expect(result.headers.get("x-request-id")).toBe(trace);
  expect(result.status).toBe(200);
  expect(
    new Headers(request.mock.calls[0][1].headers).get("x-request-id"),
  ).toBe(trace);
  expect(info.mock.calls.map(([line]) => JSON.parse(line).scope)).toEqual([
    "supabase",
    "supabase",
    "search",
  ]);
  expect(JSON.stringify(info.mock.calls)).not.toContain("sensitive");
});
test("safe invalid filter response uses a new ID and no storage", async () => {
  const result = await GET(
    new Request("https://store.example.invalid/api/search?page=-1", {
      headers: { "x-request-id": "private-value" },
    }),
  );
  expect(result.status).toBe(400);
  const body = await result.json();
  expect(body).toEqual({
    code: "invalid_filters",
    message: expect.any(String),
    requestId: result.headers.get("x-request-id"),
  });
  expect(JSON.stringify(body)).not.toContain("private-value");
  expect(request).not.toHaveBeenCalled();
});
test("search outage reports safe code and no request contents", async () => {
  request.mockImplementation(async () =>
    Response.json({ message: "never-log-this" }, { status: 503 }),
  );
  vi.useFakeTimers();
  const pending = GET(
    new Request("https://store.example.invalid/api/search?q=never-log-this", {
      headers: { "x-request-id": id },
    }),
  );
  await vi.runAllTimersAsync();
  const result = await pending;
  expect(result.status).toBe(503);
  const body = await result.json();
  expect(body).toEqual({
    code: "unavailable",
    message: expect.any(String),
    requestId: id,
  });
  expect(error).toHaveBeenCalledTimes(1);
  expect(
    JSON.stringify([error.mock.calls, info.mock.calls, body]),
  ).not.toContain("never-log-this");
});
test("server hook strips path, stack, headers, cookies and query before Sentry", async () => {
  vi.stubEnv("SENTRY_ENABLED", "true");
  vi.stubEnv(
    "SENTRY_DSN",
    "https://" + "a".repeat(32) + "@o1.ingest.us.sentry.io/123",
  );
  request.mockResolvedValue(new Response(null, { status: 200 }));
  await onRequestError(
    new Error("private-message"),
    {
      method: "POST",
      path: "/admin/private-route?token=private-query",
      headers: {
        cookie: "private-cookie",
        authorization: "private-token",
        "x-request-id": id,
      },
    },
    {
      routerKind: "App Router",
      routeType: "action",
      routePath: "/private-path",
      revalidateReason: undefined,
    },
  );
  expect(request).toHaveBeenCalledTimes(1);
  const [url, init] = request.mock.calls[0];
  expect(url).toBe("https://o1.ingest.us.sentry.io/api/123/envelope/");
  expect(init.redirect).toBe("error");
  expect(JSON.parse(init.body.split("\n")[2])).toMatchObject({
    tags: { scope: "admin", requestId: id },
    message: "request_failed",
  });
  expect(JSON.stringify([error.mock.calls, init.body])).not.toContain(
    "private-",
  );
});
test("reporter is opt-in, ignores invalid destinations and tolerates outage", async () => {
  await incident("worker", "worker_failed", id);
  vi.stubEnv("SENTRY_ENABLED", "true");
  vi.stubEnv("SENTRY_DSN", "https://example.invalid/123");
  await incident("worker", "worker_failed", id);
  expect(request).not.toHaveBeenCalled();
  request.mockRejectedValueOnce(new Error("private-error"));
  vi.stubEnv(
    "SENTRY_DSN",
    "https://" + "c".repeat(32) + "@o1.ingest.sentry.io/1",
  );
  await incident("worker", "worker_failed", id);
  expect(JSON.stringify(error.mock.calls)).toContain("monitor_delivery_failed");
  expect(JSON.stringify(error.mock.calls)).not.toContain("private-error");
});
test("sampling is stable and disabled for invalid rates", () => {
  expect(scopeFor("/unexpected/secret")).toBe("other");
  vi.stubEnv("TRACE_SAMPLE_RATE", "0.1");
  expect(sample(id)).toBe(false);
  vi.stubEnv("TRACE_SAMPLE_RATE", "0.3");
  expect(sample(id)).toBe(true);
  vi.stubEnv("TRACE_SAMPLE_RATE", "2");
  duration("checkout", id, 1, 200);
  expect(info).not.toHaveBeenCalled();
});
test("heartbeat, error streak, backlog and stopped jobs trigger at limits and clear", () => {
  vi.stubEnv("WORKER_STALE_SECONDS", "100");
  vi.stubEnv("QUEUE_DELAY_SECONDS", "80");
  vi.stubEnv("WORKER_FAILURE_LIMIT", "3");
  const pulse = {
    age_seconds: 100,
    failures: 3,
    last_run: "2026-12-25T00:00:00Z",
    run_id: id,
  };
  expect(evaluate({ pulse, dead: 1, oldest_seconds: 80 })).toEqual([
    "worker_stale",
    "repeated_failures",
    "queue_delayed",
    "jobs_stopped",
  ]);
  expect(
    evaluate({
      pulse: { ...pulse, age_seconds: 99, failures: 2 },
      dead: 0,
      oldest_seconds: 79,
    }),
  ).toEqual([]);
  expect(
    evaluate({
      pulse: { age_seconds: null, last_run: null, run_id: null, failures: 0 },
      dead: 0,
      oldest_seconds: 0,
    }),
  ).toEqual(["worker_missing"]);
  expect(
    signals.safeParse({
      pulse: { ...pulse, last_run: null },
      dead: 0,
      oldest_seconds: 0,
    }).success,
  ).toBe(false);
});
