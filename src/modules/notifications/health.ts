import "server-only";
import { pulse } from "./signals";
import { z } from "zod";
import { requestSession } from "@/lib/supabase/request";
import { hasStaffPermission } from "@/modules/identity/staff";

const count = z.int().nonnegative();
const moment = z.iso.datetime({ offset: true });
const report = z.object({
  pulse,
  pending: count,
  active: count,
  retrying: count,
  dead: count,
  quarantined: count,
  oldest_seconds: count,
  issues: z
    .array(
      z.object({
        id: z.uuid(),
        attempts: count,
        status: z.enum(["retry", "dead"]),
        code: z.enum([
          "handler_failed",
          "unsupported_event",
          "lease_expired",
          "invalid_message",
          "publish_failed",
        ]),
        next_at: moment.nullable(),
        changed: moment,
      }),
    )
    .max(20),
});
export async function jobHealth() {
  const session = await requestSession("read", "staff");
  if (
    !session ||
    !(await hasStaffPermission(session.db, "admin.access")) ||
    !(await hasStaffPermission(session.db, "jobs.read"))
  )
    return null;
  const { data, error } = await session.db.rpc("job_monitor");
  const parsed = report.safeParse(data);
  return !error && parsed.success ? parsed.data : "failed";
}
