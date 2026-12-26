import { evaluate, alerts } from "@/modules/notifications/signals";
import Link from "next/link";
import { redirect } from "next/navigation";
import { jobHealth } from "@/modules/notifications/health";
import { en } from "@/lib/en";
export const dynamic = "force-dynamic";
export const metadata = { title: "Background jobs" };
const labels = {
  pending: "Awaiting publication",
  active: "Queued or processing",
  retrying: "Scheduled retries",
  dead: "Stopped jobs",
  quarantined: "Quarantined messages",
};
const reasons = {
  handler_failed: "Notification preparation failed",
  unsupported_event: "Unsupported event version",
  lease_expired: "Worker lease expired",
  invalid_message: "Invalid queue message",
  publish_failed: "Queue publication failed",
};
function date(value: string) {
  return (
    <time dateTime={value}>
      {new Date(value).toLocaleString("en-PK", { timeZone: "Asia/Karachi" })}{" "}
      PKT
    </time>
  );
}
export default async function Jobs() {
  const data = await jobHealth();
  if (!data) redirect("/admin");
  return (
    <div className="staff">
      <nav>
        <strong>{en.staffArea}</strong>
        <Link href="/admin">{en.admin}</Link>
      </nav>
      <main id="main" tabIndex={-1}>
        <h1>Background jobs</h1>
        <a href="/admin/jobs">Refresh status</a>
        {data === "failed" ? (
          <p role="alert">
            Job status is unavailable. Refresh before assessing the queue.
          </p>
        ) : (
          <>
            <p>
              Development mode records notification requests. No customer
              messages are sent.
            </p>
            <section className="mt-6 space-y-2 rounded-xl border border-[var(--line)] p-5">
              <h2 className="text-xl font-semibold">Worker health</h2>
              <p>
                Last completed run &middot;{" "}
                {data.pulse.last_run
                  ? date(data.pulse.last_run)
                  : "No run recorded"}
              </p>
              {data.pulse.run_id && (
                <p className="text-sm">
                  Run ID <code>{data.pulse.run_id}</code>
                </p>
              )}
              <p>Consecutive runs with errors &middot; {data.pulse.failures}</p>
              {evaluate(data).map((code) => (
                <p
                  key={code}
                  role="alert"
                  className="rounded-lg bg-amber-50 p-3 text-amber-950"
                >
                  {alerts[code]}
                </p>
              ))}
            </section>
            <dl className="my-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {(Object.keys(labels) as (keyof typeof labels)[]).map((key) => (
                <div
                  key={key}
                  className="rounded-xl border border-[var(--line)] p-4"
                >
                  <dt>{labels[key]}</dt>
                  <dd className="text-3xl font-semibold tabular-nums">
                    {data[key].toLocaleString("en-PK")}
                  </dd>
                </div>
              ))}
              <div className="rounded-xl bg-[var(--wash)] p-4">
                <dt>Oldest open job</dt>
                <dd className="text-3xl font-semibold tabular-nums">
                  {data.active + data.pending + data.retrying
                    ? data.oldest_seconds.toLocaleString("en-PK") + " s"
                    : "None"}
                </dd>
              </div>
            </dl>
            <p className="text-sm">
              Counts overlap. A publication retry is also awaiting publication.
              Quarantine includes past incidents.
            </p>
            {data.quarantined > 0 && (
              <p className="my-5 rounded-lg bg-amber-50 p-4 text-amber-950">
                Ask an operator to review quarantined messages before replaying
                any event.
              </p>
            )}
            <h2 className="mt-6 text-xl font-semibold">
              Retries and stopped jobs
            </h2>
            {!data.issues.length ? (
              <p>No pending retries or stopped jobs.</p>
            ) : (
              <>
                <p>
                  Showing up to 20 recent issues. Use the event ID to trace a
                  job.
                </p>
                <ul className="divide-y divide-[var(--line)]">
                  {data.issues.map((entry) => (
                    <li key={entry.id} className="space-y-2 py-4">
                      <div className="flex flex-wrap justify-between gap-2">
                        <b>{reasons[entry.code]}</b>
                        <span>Attempts &middot; {entry.attempts}</span>
                      </div>
                      <p>
                        {entry.next_at ? (
                          <>Next attempt {date(entry.next_at)}</>
                        ) : (
                          <>Stopped {date(entry.changed)}</>
                        )}
                      </p>
                      <p className="text-sm">
                        Event ID <code>{entry.id}</code>
                      </p>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </>
        )}
      </main>
    </div>
  );
}
