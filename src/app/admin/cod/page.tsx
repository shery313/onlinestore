import Link from "next/link";
import { redirect } from "next/navigation";
import { Submit } from "@/components/ui/submit";
import { en } from "@/lib/en";
import { formatPKR } from "@/lib/money";
import { codReport } from "@/modules/orders/cod";
import { submitCod } from "./actions";

export const dynamic = "force-dynamic";
export const metadata = { title: en.codTitle };
const notices = new Map([
  ["ok", "Entry recorded. Check the current balance below."],
  [
    "mismatch",
    "Amount differs from the order total. Evidence saved. Payment status unchanged.",
  ],
  [
    "invalid",
    "Check the reference and enter a non-negative amount with up to two decimal places.",
  ],
  ["stale", "This step is no longer available. Review the latest entry."],
  ["failed", "Could not verify the entry. Check the order before retrying."],
]);
function date(value: string) {
  return (
    <time dateTime={value}>
      {new Date(value).toLocaleString("en-PK", {
        timeZone: "Asia/Karachi",
        dateStyle: "medium",
        timeStyle: "short",
      })}{" "}
      PKT
    </time>
  );
}
export default async function CodPage({
  searchParams,
}: PageProps<"/admin/cod">) {
  const query = await searchParams;
  const data = await codReport(query);
  if (!data) redirect("/admin");
  const notice =
    typeof query.result === "string" ? notices.get(query.result) : null;
  const href = (page: number) =>
    typeof data === "string"
      ? "/admin/cod"
      : "/admin/cod?" +
        new URLSearchParams({
          page: String(page),
          ref: data.ref,
          state: data.state,
        });
  return (
    <div className="staff">
      <nav>
        <strong>{en.staffArea}</strong>
        <Link href="/admin">{en.admin}</Link>
        <Link href="/admin/orders">{en.staffOrders}</Link>
      </nav>
      <main id="main" tabIndex={-1}>
        <h1>{en.codTitle}</h1>
        {notice && (
          <p
            className="my-4 font-semibold"
            role={query.result === "ok" ? "status" : "alert"}
          >
            {notice}
          </p>
        )}
        {typeof data === "string" ? (
          <p role="alert">
            {data === "failed" ? "Balances unavailable." : "Invalid search."}{" "}
            <Link href="/admin/cod">Reload all orders</Link>
          </p>
        ) : (
          <>
            <p>All delivered orders. Totals stay the same when you filter.</p>
            <dl className="my-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {(
                Object.keys(en.codTotals) as Array<keyof typeof en.codTotals>
              ).map((key) => (
                <div
                  key={key}
                  className="rounded-xl border border-slate-300 p-4"
                >
                  <dt>{en.codTotals[key]}</dt>
                  <dd className="text-xl font-semibold tabular-nums wrap-anywhere">
                    {formatPKR(data[key])}
                  </dd>
                </div>
              ))}
            </dl>
            <form action="/admin/cod" className="browse">
              <label>
                {en.orderRef}
                <input
                  name="ref"
                  type="search"
                  defaultValue={data.ref}
                  maxLength={16}
                  pattern="[a-fA-F0-9]{16}"
                />
              </label>
              <label>
                Payment status
                <select name="state" defaultValue={data.state}>
                  <option value="">{en.allStates}</option>
                  {Object.entries(en.codStates).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                  <option value="mismatch">Open mismatches</option>
                </select>
              </label>
              <button type="submit">{en.findOrders}</button>
              <Link href="/admin/cod">Reset</Link>
            </form>
            {!data.rows.length && (
              <p role="status">No delivered orders match this search.</p>
            )}
            {data.rows.slice(0, 20).map((row) => {
              const step =
                row.status === "pending_collection"
                  ? "collected_by_courier"
                  : "remitted_to_store";
              const ex = row.exception;
              return (
                <article
                  key={row.order_number}
                  className="grid gap-4 border-b border-slate-300 py-6 md:grid-cols-2 wrap-anywhere"
                >
                  <div className="space-y-2">
                    <h2 className="font-bold">
                      <Link href={"/admin/orders?ref=" + row.order_number}>
                        #{row.order_number}
                      </Link>{" "}
                      &middot; {formatPKR(row.total_minor)}
                    </h2>
                    <p>{en.codStates[row.status]}</p>
                    {row.collected_at && (
                      <p>
                        Collected &middot; {row.collection_ref} &middot;{" "}
                        {date(row.collected_at)}
                      </p>
                    )}
                    {row.remitted_at && (
                      <p>
                        Remitted &middot; {row.remittance_ref} &middot;{" "}
                        {date(row.remitted_at)}
                      </p>
                    )}
                    {ex && (
                      <p className="rounded-lg bg-amber-50 p-3 text-amber-950">
                        {row.mismatch ? "Open" : "Resolved"}{" "}
                        {ex.stage === "collected_by_courier"
                          ? "collection"
                          : "remittance"}{" "}
                        mismatch &middot; {formatPKR(ex.amount)} reported
                        &middot; {ex.reference} &middot; {date(ex.at)}
                      </p>
                    )}
                  </div>
                  {data.canWrite && row.status !== "remitted_to_store" && (
                    <div className="identity">
                      <form action={submitCod}>
                        <input
                          type="hidden"
                          name="ref"
                          value={row.order_number}
                        />
                        <input type="hidden" name="step" value={step} />
                        <label>
                          Reported amount (PKR)
                          <input
                            name="amount"
                            inputMode="decimal"
                            pattern="[0-9]{1,14}([.][0-9]{1,2})?"
                            required
                          />
                        </label>
                        <label>
                          Receipt or statement reference
                          <input name="evidence" maxLength={160} required />
                        </label>
                        <Submit
                          label={
                            step === "collected_by_courier"
                              ? "Record courier collection"
                              : "Record store remittance"
                          }
                        />
                      </form>
                    </div>
                  )}
                </article>
              );
            })}
            <div className="flex gap-6 py-5">
              {data.page > 1 && (
                <Link href={href(data.page - 1)}>Previous</Link>
              )}
              {data.rows.length > 20 && data.page < 99999 && (
                <Link href={href(data.page + 1)}>Next</Link>
              )}
            </div>
          </>
        )}
      </main>
    </div>
  );
}
