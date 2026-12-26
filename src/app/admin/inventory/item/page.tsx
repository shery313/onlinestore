import { randomUUID } from "node:crypto";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Submit } from "@/components/ui/submit";
import { en } from "@/lib/en";
import { inventoryHistory } from "@/modules/inventory/adjustments";
import { submitAdjustment } from "./actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Stock history" };
const messages = new Map([
  ["ok", "Change recorded. The current balance is shown below."],
  ["invalid", "Check the quantity and provide a reason for this change."],
  [
    "range",
    "This change would consume reserved stock or exceed the stock limit.",
  ],
  [
    "stale",
    "Stock or request details changed. Review the latest balance before submitting again.",
  ],
  ["unchanged", "This threshold is already set."],
  [
    "failed",
    "Unable to confirm the change. Check the history before retrying.",
  ],
]);
const labels = {
  receipt: "Stock receipt",
  correction: "Stock correction",
  threshold: "Low-stock threshold",
  reserve: "Reservation",
  release: "Reservation released",
  dispatch: "Dispatch",
};
function signed(value: number) {
  return value > 0 ? "+" + value : String(value);
}
export default async function Item({
  searchParams,
}: PageProps<"/admin/inventory/item">) {
  const query = await searchParams;
  const data = await inventoryHistory(query);
  if (!data) redirect("/admin");
  const message =
    typeof query.result === "string" ? messages.get(query.result) : null;
  const available = typeof data === "string" ? 0 : data.on_hand - data.reserved;
  const link = (page: number) =>
    typeof data === "string"
      ? "/admin/inventory"
      : "/admin/inventory/item?variant=" + data.variant + "&page=" + page;
  return (
    <div className="staff">
      <nav>
        <strong>{en.staffArea}</strong>
        <Link href="/admin">{en.admin}</Link>
        <Link href="/admin/inventory">{en.inventory}</Link>
      </nav>
      <main id="main" tabIndex={-1}>
        {typeof data === "string" ? (
          <>
            <h1>Stock history</h1>
            <p role="alert">
              {data === "failed"
                ? en.inventoryError
                : "Stock record unavailable."}{" "}
              <Link href="/admin/inventory">Back to inventory</Link>
            </p>
          </>
        ) : (
          <>
            <h1 className="wrap-anywhere">{data.sku}</h1>
            {message && (
              <p
                className="my-4 font-semibold"
                role={query.result === "ok" ? "status" : "alert"}
              >
                {message}
              </p>
            )}
            <dl className="my-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[
                [en.onHand, data.on_hand],
                [en.reserved, data.reserved],
                [en.available, available],
                ["Low-stock threshold", data.threshold ?? "Not set"],
              ].map(([label, value]) => (
                <div
                  key={label}
                  className="rounded-xl border border-slate-300 p-4"
                >
                  <dt>{label}</dt>
                  <dd className="text-xl font-semibold tabular-nums wrap-anywhere">
                    {value}
                  </dd>
                </div>
              ))}
            </dl>
            {data.threshold !== null && available <= data.threshold && (
              <p className="mb-5 rounded-lg bg-amber-50 p-3 text-amber-950">
                Low stock. Available units are at or below the threshold.
              </p>
            )}
            <div className="grid items-start gap-8 lg:grid-cols-2">
              {data.canAdjust && (
                <section
                  className="identity w-full rounded-xl bg-[var(--wash)]"
                  style={{ margin: 0 }}
                >
                  <h2>Stock controls</h2>
                  <p className="mb-5">
                    Each change is saved with your staff ID and reason.
                  </p>
                  {(["receipt", "correction", "threshold"] as const).map(
                    (operation) => (
                      <details key={operation}>
                        <summary>{labels[operation]}</summary>
                        <form action={submitAdjustment}>
                          <input
                            type="hidden"
                            name="item"
                            value={data.variant}
                          />
                          <input
                            type="hidden"
                            name="expected_version"
                            value={data.version}
                          />
                          <input
                            type="hidden"
                            name="request_key"
                            value={randomUUID()}
                          />
                          <input
                            type="hidden"
                            name="operation"
                            value={operation}
                          />
                          <label>
                            {operation === "receipt"
                              ? "Units received"
                              : operation === "correction"
                                ? "Change in units (e.g. -2 or 3)"
                                : "Flag when available units fall to or below"}
                            <input
                              type="number"
                              required
                              step={1}
                              name="units"
                              min={
                                operation === "receipt"
                                  ? 1
                                  : operation === "correction"
                                    ? -available
                                    : 0
                              }
                              max={
                                operation === "threshold"
                                  ? 2147483647
                                  : 2147483647 - data.on_hand
                              }
                            />
                          </label>
                          <label>
                            Reason or document reference
                            <textarea name="note" required maxLength={300} />
                          </label>
                          <Submit
                            label={
                              operation === "receipt"
                                ? "Add received units"
                                : operation === "correction"
                                  ? "Apply correction"
                                  : "Set threshold"
                            }
                          />
                        </form>
                      </details>
                    ),
                  )}
                </section>
              )}
              <section className="min-w-0">
                <h2>Stock history</h2>
                {!data.entries.length && <p>No activity on this page.</p>}
                <ol className="divide-y divide-slate-200">
                  {data.entries.slice(0, 20).map((e) => (
                    <li className="space-y-1 py-4 wrap-anywhere" key={e.id}>
                      <div className="flex flex-wrap justify-between gap-2">
                        <strong>{labels[e.kind]}</strong>
                        <time dateTime={e.at} className="text-sm">
                          {new Date(e.at).toLocaleString("en-PK", {
                            timeZone: "Asia/Karachi",
                          })}{" "}
                          PKT
                        </time>
                      </div>
                      {e.kind === "threshold" ? (
                        <p>
                          {e.before ?? "Not set"} to {e.threshold} units
                        </p>
                      ) : (
                        <p>
                          On hand {signed(e.delta)} &middot; Reserved{" "}
                          {signed(e.reserved)}
                          {e.before !== null &&
                            " (" +
                              e.before +
                              " to " +
                              (e.before + e.delta) +
                              " on hand)"}
                        </p>
                      )}
                      {e.reason && (
                        <p className="whitespace-pre-line">{e.reason}</p>
                      )}
                      <details className="text-sm">
                        <summary className="cursor-pointer py-3">
                          Audit details
                        </summary>
                        {e.actor_id && <p>Staff ID {e.actor_id}</p>}
                        <p>Reference {e.reference}</p>
                      </details>
                    </li>
                  ))}
                </ol>
                <div className="flex gap-6 py-4">
                  {data.page > 1 && (
                    <Link href={link(data.page - 1)}>{en.previous}</Link>
                  )}
                  {data.entries.length > 20 && data.page < 99999 && (
                    <Link href={link(data.page + 1)}>{en.next}</Link>
                  )}
                </div>
              </section>
            </div>
          </>
        )}
      </main>
    </div>
  );
}
