import Link from "next/link";
import { en } from "@/lib/en";
import { formatPKR } from "@/lib/money";
import { stages, type Snapshot } from "@/modules/analytics/dashboard";

const panel = "min-w-0 rounded-2xl border border-[var(--line)] bg-white p-5";
const heading = "text-xl font-semibold";
const row = "flex w-full justify-between gap-4 py-2 tabular-nums";
export function Dashboard({ metrics }: { metrics: Snapshot | null }) {
  if (!metrics)
    return (
      <p role="alert">
        Dashboard figures are unavailable. <a href="/admin">Try again</a>
      </p>
    );
  const { stages: counts, cod, stock } = metrics;
  if (!counts && !stock)
    return <p>Your staff account has no reporting permissions.</p>;
  const total = stages.reduce((sum, s) => sum + (counts?.[s] ?? 0), 0);
  const alerts = [
    {
      label: "Failed deliveries",
      count: counts?.delivery_failed,
      href: "/admin/orders?state=delivery_failed",
    },
    {
      label: "Returning to store",
      count: counts?.return_to_origin,
      href: "/admin/orders?state=return_to_origin",
    },
    {
      label: "Open COD mismatches",
      count: cod?.mismatches,
      href: "/admin/cod?state=mismatch",
    },
  ].filter((item) => item.count);
  return (
    <div className="space-y-6 tabular-nums">
      <div className="flex flex-wrap items-center justify-between gap-x-4">
        <p>
          Updated{" "}
          <time dateTime={metrics.as_of}>
            {new Date(metrics.as_of).toLocaleString("en-PK", {
              timeZone: "Asia/Karachi",
              dateStyle: "medium",
              timeStyle: "short",
            })}{" "}
            PKT
          </time>
        </p>
        <a href="/admin">Refresh dashboard</a>
      </div>
      <div className={cod ? "grid gap-4 xl:grid-cols-3" : "grid gap-4"}>
        {counts && (
          <section className="rounded-2xl bg-[var(--ink)] p-5 text-[var(--paper)]">
            <h2>All non-archived orders</h2>
            <p className="my-2 text-4xl font-semibold">
              {total.toLocaleString("en-PK")}
            </p>
            <Link href="/admin/orders?state=pending_confirmation">
              {counts.pending_confirmation ?? 0} awaiting confirmation
            </Link>
          </section>
        )}
        {cod && (
          <section className="rounded-2xl bg-[var(--wash)] p-5 xl:col-span-2">
            <h2>Delivered COD awaiting store receipt</h2>
            <p className="my-2 text-3xl font-semibold">
              {formatPKR(cod.pending + cod.outstanding)}
            </p>
            <div className="flex flex-wrap gap-x-6">
              <Link href="/admin/cod?state=pending_collection">
                Awaiting collection &middot; {formatPKR(cod.pending)}
              </Link>
              <Link href="/admin/cod?state=collected_by_courier">
                Held by courier &middot; {formatPKR(cod.outstanding)}
              </Link>
            </div>
          </section>
        )}
      </div>
      <div className="grid items-start gap-5 xl:grid-cols-2">
        {counts && (
          <section className={panel + " xl:row-span-2"}>
            <h2 className={heading}>Fulfilment stages</h2>
            {total === 0 ? (
              <p className="mt-3">No orders yet.</p>
            ) : (
              <ul className="mt-3 divide-y divide-[var(--line)]">
                {stages.map((s) => {
                  const n = counts[s] ?? 0;
                  return (
                    <li key={s}>
                      <Link
                        prefetch={false}
                        href={"/admin/orders?state=" + s}
                        className={row}
                      >
                        <span>{en.orderStatus[s]}</span>
                        <span className="flex items-center gap-3 font-semibold">
                          <span
                            aria-hidden="true"
                            className="hidden h-2 w-20 overflow-hidden rounded-full bg-[var(--wash)] sm:block"
                          >
                            <span
                              className="block h-full rounded-full bg-[var(--accent)]"
                              style={{ width: (100 * n) / total + "%" }}
                            />
                          </span>
                          {n}
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        )}
        {counts && (
          <section className={panel}>
            <h2 className={heading}>Needs attention</h2>
            {alerts.length === 0 ? (
              <p className="mt-3">No open exceptions in your queues.</p>
            ) : (
              <ul className="mt-3 space-y-2">
                {alerts.map((item) => (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      className={
                        row + " rounded-lg bg-amber-50 px-3 text-amber-950"
                      }
                    >
                      {item.label}
                      <b>{item.count}</b>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
        {stock && (
          <section className={panel}>
            <div className="flex items-center justify-between gap-3">
              <h2 className={heading}>Low stock</h2>
              <b className="rounded-full bg-[var(--wash)] px-3">
                {stock.count} {stock.count === 1 ? "SKU" : "SKUs"}
              </b>
            </div>
            {stock.count ? (
              <>
                <p className="mt-2 text-sm">
                  Available units / threshold &middot; lowest first
                </p>
                <ul className="divide-y divide-[var(--line)]">
                  {stock.items.map((i) => (
                    <li key={i.variant_id}>
                      <Link
                        className={row}
                        prefetch={false}
                        href={"/admin/inventory/item?variant=" + i.variant_id}
                      >
                        <span>{i.sku}</span>
                        <b className="shrink-0">
                          {i.available} / {i.threshold}
                        </b>
                      </Link>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p className="mt-3">
                No SKUs at or below a configured threshold.
              </p>
            )}
            <Link href="/admin/inventory">View inventory</Link>
          </section>
        )}
      </div>
    </div>
  );
}
