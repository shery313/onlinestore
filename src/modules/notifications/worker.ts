import { randomUUID } from "node:crypto";
import { z } from "zod";

const count = z.int().nonnegative().max(50);
const dispatch = z.object({
  published: count,
  failed: count,
  exhausted: count,
});
const claim = z
  .discriminatedUnion("status", [
    z.object({ status: z.literal("quarantined") }),
    z.object({
      status: z.literal("leased"),
      event_id: z.uuid(),
      event_type: z.string(),
      attempt: z.int().min(1).max(5),
      lease: z.uuid(),
    }),
  ])
  .nullable();
const finished = z.enum(["completed", "ignored", "retry", "dead", "stale"]);
type Intent = "confirmation" | "shipment";
type Result = Intent | "ignored" | "unsupported_event" | "handler_failed";
type Rpc = (
  name: "dispatch_events" | "claim_event" | "finish_event",
  args: Record<string, unknown>,
) => Promise<unknown>;
type Log = {
  run: string;
  action: string;
  event?: string;
  attempt?: number;
  published?: number;
  failed?: number;
  exhausted?: number;
  level: "info" | "warn" | "error";
};

// Preparing an intent has no external effects. The database persists the development
// sink idempotently in the same transaction as the acknowledgement.
export interface NotificationAdapter {
  prepare(
    event: "order.created.v1" | "order.shipped.v1",
    idempotencyKey: string,
  ): Promise<Intent>;
}
export const developmentSink: NotificationAdapter = {
  async prepare(event) {
    return event === "order.created.v1" ? "confirmation" : "shipment";
  },
};
const noNotification = new Set([
  "order.confirmed.v1",
  "order.processing.v1",
  "order.packed.v1",
  "order.delivered.v1",
  "order.delivery_failed.v1",
  "order.return_to_origin.v1",
  "order.returned.v1",
  "order.cancelled.v1",
  "cod.collected_by_courier.v1",
  "cod.remitted_to_store.v1",
  "return.inspected.v1",
]);
async function handle(
  kind: string,
  event: string,
  adapter: NotificationAdapter,
): Promise<Result> {
  if (noNotification.has(kind)) return "ignored";
  if (kind !== "order.created.v1" && kind !== "order.shipped.v1")
    return "unsupported_event";
  try {
    return await adapter.prepare(kind, "notifications.v1:" + event);
  } catch {
    return "handler_failed";
  }
}
export async function runBatch({
  rpc,
  log,
  adapter = developmentSink,
  limit = 10,
  run: runId,
}: {
  rpc: Rpc;
  log: (record: Log) => void;
  adapter?: NotificationAdapter;
  limit?: number;
  run?: string;
}) {
  const run = runId === undefined ? randomUUID() : z.uuidv4().parse(runId);
  const size = z.int().min(1).max(50).parse(limit);
  let errors = 0;
  try {
    const report = dispatch.parse(
      await rpc("dispatch_events", { batch_size: size }),
    );
    log({
      run,
      action: "dispatch",
      ...report,
      level: report.exhausted ? "error" : report.failed ? "warn" : "info",
    });
    errors += report.failed;
  } catch {
    log({ run, action: "dispatch_unavailable", level: "error" });
    errors++;
  }
  for (let i = 0; i < size; i++) {
    try {
      const job = claim.parse(await rpc("claim_event", {}));
      if (!job) break;
      if (job.status === "quarantined") {
        log({ run, level: "error", action: "quarantined" });
        errors++;
        continue;
      }
      const context = { run, event: job.event_id, attempt: job.attempt };
      const outcome = await handle(job.event_type, job.event_id, adapter);
      const state = finished.parse(
        await rpc("finish_event", {
          event_key: job.event_id,
          lease: job.lease,
          outcome,
        }),
      );
      const level =
        state === "dead"
          ? "error"
          : state === "retry" || state === "stale"
            ? "warn"
            : "info";
      if (level !== "info") errors++;
      log({ ...context, level, action: state });
    } catch {
      log({ run, action: "queue_unavailable", level: "error" });
      errors++;
      break;
    }
  }
  return { run, errors };
}
