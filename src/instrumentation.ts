import type { Instrumentation } from "next";
import { incident, requestId, scopeFor } from "./lib/observability/telemetry";
export const onRequestError: Instrumentation.onRequestError = async (
  _error,
  request,
) => {
  await incident(
    scopeFor(request.path),
    "request_failed",
    requestId(request.headers["x-request-id"]),
  );
};
