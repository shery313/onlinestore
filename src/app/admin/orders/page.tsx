import { ReturnInspection } from "@/components/admin/return-inspection";
import Link from "next/link";
import { redirect } from "next/navigation";
import { en } from "@/lib/en";
import { formatPKR } from "@/lib/money";
import { staffOrders, transitions } from "@/modules/orders/fulfillment";
import { Submit } from "@/components/ui/submit";
import { transition } from "./actions";

export const dynamic = "force-dynamic";
export const metadata = { title: en.staffOrders };
function date(iso: string) {
  return (
    <time dateTime={iso}>
      {new Date(iso).toLocaleString("en-PK", {
        dateStyle: "medium",
        timeStyle: "short",
        timeZone: "Asia/Karachi",
      })}
    </time>
  );
}
export default async function Orders({
  searchParams,
}: PageProps<"/admin/orders">) {
  const query = await searchParams;
  const result = await staffOrders(query);
  if (!result) redirect("/admin");
  const order = typeof result === "object" ? result.order : null;
  return (
    <div className="staff">
      <nav>
        <strong>{en.staffArea}</strong>
        <Link href="/admin">{en.admin}</Link>
      </nav>
      <main id="main" tabIndex={-1}>
        <h1>{en.staffOrders}</h1>
        {query.inspection === "error" && (
          <p role="alert">
            Could not save the inspection. Check the quantities, receipt
            confirmation and current order status before retrying.
          </p>
        )}
        {query.error === "1" && <p role="alert">{en.orderConflict}</p>}
        {!order && (
          <form action="/admin/orders" className="browse">
            <label>
              {en.orderRef}
              <input
                name="ref"
                type="search"
                maxLength={16}
                pattern="[a-fA-F0-9]{16}"
              />
            </label>
            <label>
              {en.allStates}
              <select
                name="state"
                defaultValue={
                  typeof query.state === "string" ? query.state : ""
                }
              >
                <option value="">{en.allStates}</option>
                {Object.entries(en.orderStatus).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <button type="submit">{en.findOrders}</button>
          </form>
        )}
        {typeof result === "string" ? (
          <p role="alert">
            {result === "failed" ? en.orderFailed : en.orderMissing}
          </p>
        ) : result.rows ? (
          <>
            {result.rows.length === 0 && <p>{en.orderMissing}</p>}
            <ul className="divide-y divide-[var(--line)]">
              {result.rows.map((row) => (
                <li
                  key={row.order_number}
                  className="grid items-center gap-2 py-4 md:grid-cols-4"
                >
                  <Link
                    prefetch={false}
                    href={"/admin/orders?ref=" + row.order_number}
                  >
                    #{row.order_number}
                  </Link>
                  {date(row.created_at)}
                  <b>{en.orderStatus[row.status]}</b>
                  <span>{formatPKR(row.total_minor)}</span>
                </li>
              ))}
            </ul>
            <div className="flex gap-6">
              {result.page > 1 && (
                <Link
                  href={{
                    pathname: "/admin/orders",
                    query: { state: result.state, page: result.page - 1 },
                  }}
                >
                  {en.previous}
                </Link>
              )}
              {result.more && (
                <Link
                  href={{
                    pathname: "/admin/orders",
                    query: { state: result.state, page: result.page + 1 },
                  }}
                >
                  {en.next}
                </Link>
              )}
            </div>
          </>
        ) : (
          order && (
            <>
              <Link href="/admin/orders">{en.staffOrders}</Link>
              {query.saved === "1" && <p role="status">{en.orderSaved}</p>}
              <h2>
                #{order.order_number} · {en.orderStatus[order.status]}
              </h2>
              <div className="grid items-start gap-8 lg:grid-cols-2">
                <div className="space-y-5">
                  {date(order.created_at)}
                  <section className="rounded-xl bg-[var(--wash)] p-5">
                    <h2>{en.destination}</h2>
                    <p>
                      {order.address.name} · <bdi>{order.address.phone}</bdi>
                    </p>
                    <p>
                      {order.address.street}, {order.address.city},{" "}
                      {order.address.region}
                    </p>
                    {order.address.notes && (
                      <p className="mt-2 whitespace-pre-line">
                        {order.address.notes}
                      </p>
                    )}
                    <p>{order.method}</p>
                    {order.shipment && (
                      <p>
                        {order.shipment.courier} · {order.shipment.code}
                        <br />
                        {order.shipment.url}
                      </p>
                    )}
                  </section>
                  <h2>{en.orderItems}</h2>
                  <ul>
                    {order.items.map((item, i) => (
                      <li className="border-b py-3" key={i}>
                        <b>{item.title}</b> · {item.sku}
                        <div className="flex flex-wrap justify-between gap-2">
                          <span>
                            {item.quantity} × {formatPKR(item.price)}
                          </span>
                          {formatPKR(item.total)}
                        </div>
                      </li>
                    ))}
                  </ul>
                  <dl>
                    {(
                      [
                        [en.amounts.subtotal_minor, order.subtotal],
                        [en.amounts.discount_minor, order.discount],
                        [en.amounts.tax_minor, order.tax],
                        [en.amounts.shipping_minor, order.shipping],
                        [en.amounts.total_minor, order.total_minor],
                      ] as const
                    ).map(([label, value]) => (
                      <div
                        className="flex flex-wrap justify-between gap-2 last:font-bold"
                        key={label}
                      >
                        <dt>{label}</dt>
                        <dd>{formatPKR(value)}</dd>
                      </div>
                    ))}
                  </dl>
                </div>
                <div>
                  {(order.status === "return_to_origin" ||
                    order.status === "returned") && (
                    <ReturnInspection
                      reference={order.order_number}
                      items={order.items}
                    />
                  )}
                  {result.canWrite && transitions[order.status].length > 0 && (
                    <section className="identity w-full rounded-xl bg-[var(--wash)]">
                      <h2>{en.fulfillment}</h2>
                      {transitions[order.status].map((target) => (
                        <details key={target}>
                          <summary>
                            {en.moveTo} · {en.orderStatus[target]}
                          </summary>
                          <form action={transition}>
                            <input
                              type="hidden"
                              name="ref"
                              value={order.order_number}
                            />
                            <input
                              type="hidden"
                              name="expected"
                              value={order.status}
                            />
                            <input type="hidden" name="target" value={target} />
                            {target === "shipped" && (
                              <>
                                <p>{en.dispatchWarning}</p>
                                <label>
                                  {en.courier}
                                  <input
                                    name="carrier"
                                    maxLength={120}
                                    required
                                  />
                                </label>
                                <label>
                                  {en.trackingId}
                                  <input
                                    name="tracking"
                                    maxLength={120}
                                    required
                                  />
                                </label>
                                <label>
                                  {en.trackingLink}
                                  <input
                                    type="url"
                                    name="link"
                                    pattern="https://.+"
                                    maxLength={500}
                                  />
                                </label>
                              </>
                            )}
                            {target === "cancelled" && (
                              <p>{en.cancelWarning}</p>
                            )}

                            <label>
                              {en.reason}
                              <textarea name="note" maxLength={260} required />
                            </label>
                            <Submit
                              label={en.moveTo + " · " + en.orderStatus[target]}
                            />
                          </form>
                        </details>
                      ))}
                    </section>
                  )}
                  <h2 className="mt-6">{en.timeline}</h2>
                  <ol>
                    {order.history.map((h) => (
                      <li className="border-l-2 pb-4 pl-4" key={h.status}>
                        <b>{en.orderStatus[h.status]}</b>
                        <br />
                        {date(h.at)}
                        <p>{h.reason.replace(h.status + " - ", "")}</p>
                      </li>
                    ))}
                  </ol>
                </div>
              </div>
            </>
          )
        )}
      </main>
    </div>
  );
}
