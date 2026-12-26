import { catalog, type Query } from "@/modules/catalog/read";
import { duration, requestId } from "@/lib/observability/telemetry";
import { reportAfterResponse } from "@/lib/observability/report";

export async function GET(request: Request) {
  const trace = requestId(request.headers.get("x-request-id"));
  const start = performance.now();
  const respond = (status: number, body: unknown) => {
    duration("search", trace, start, status);
    return Response.json(body, {
      status,
      headers: { "X-Request-Id": trace, "Cache-Control": "no-store" },
    });
  };
  const params = new URL(request.url).searchParams;
  const query: Query = Object.create(null);
  for (const [key, value] of params)
    query[key] = key in query ? params.getAll(key) : value;
  const result = await catalog(query, trace).catch(() => "failed" as const);
  if (typeof result === "string") {
    if (result === "invalid")
      return respond(400, {
        code: "invalid_filters",
        message: "Check your search filters.",
        requestId: trace,
      });
    reportAfterResponse("search", "search_unavailable", trace);
    return respond(503, {
      code: "unavailable",
      message: "Search is temporarily unavailable.",
      requestId: trace,
    });
  }
  return respond(200, {
    items: result.items,
    page: result.page,
    more: result.more,
  });
}
