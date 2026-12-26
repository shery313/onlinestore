import "server-only";
import { after } from "next/server";
import { incident, type Scope, type Incident } from "./telemetry";

export function reportAfterResponse(
  scope: Scope,
  code: Incident,
  trace: string,
) {
  // Schedule delivery outside the response path. Tests without a Next request
  // scope still exercise the same safe reporter.
  try {
    after(() => incident(scope, code, trace));
  } catch {
    void incident(scope, code, trace);
  }
}
