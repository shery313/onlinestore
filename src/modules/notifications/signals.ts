import { z } from "zod";

const seconds = z.int().nonnegative();
export const pulse = z
  .object({
    last_run: z.iso.datetime({ offset: true }).nullable(),
    run_id: z.uuid().nullable(),
    age_seconds: seconds.nullable(),
    failures: seconds,
  })
  .refine(
    (v) =>
      (v.last_run === null) === (v.run_id === null) &&
      (v.last_run === null) === (v.age_seconds === null),
  );
export const signals = z.object({
  pulse,
  oldest_seconds: seconds,
  dead: seconds,
});
export const alerts = {
  worker_missing:
    "No completed worker run has been recorded. Check the schedule and credentials.",
  worker_stale:
    "Worker heartbeat overdue. Check the scheduler and worker logs.",
  repeated_failures:
    "Consecutive batches reported errors. Inspect the latest worker runs.",
  queue_delayed:
    "The oldest open job exceeded the queue age limit. Check processing capacity.",
  jobs_stopped: "Stopped jobs need operator review before replay.",
};
function threshold(raw: string | undefined, fallback: number) {
  const value = Number(raw);
  return Number.isSafeInteger(value) && value > 0 ? value : fallback;
}
export function evaluate(data: z.infer<typeof signals>) {
  const result: (keyof typeof alerts)[] = [];
  if (data.pulse.age_seconds === null) result.push("worker_missing");
  else if (
    data.pulse.age_seconds >= threshold(process.env.WORKER_STALE_SECONDS, 300)
  )
    result.push("worker_stale");
  if (data.pulse.failures >= threshold(process.env.WORKER_FAILURE_LIMIT, 2))
    result.push("repeated_failures");
  if (data.oldest_seconds >= threshold(process.env.QUEUE_DELAY_SECONDS, 300))
    result.push("queue_delayed");
  if (data.dead) result.push("jobs_stopped");
  return result;
}
