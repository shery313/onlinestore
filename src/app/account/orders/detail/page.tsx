import Link from "next/link";
import { notFound } from "next/navigation";
import { CustomerAccess } from "@/components/storefront/customer-access";
import { requireCustomer } from "@/modules/customers/access";
import { en } from "@/lib/en";
import { formatPKR } from "@/lib/money";

export const dynamic = "force-dynamic";
export const metadata = { title: en.orders };
export default async function Order({
  searchParams,
}: PageProps<"/account/orders/detail">) {
  const { orders } = await requireCustomer("read");
  const { reference } = await searchParams;
  if (typeof reference !== "string") notFound();
  const order = await orders.detail(reference);
  if (!order) notFound();
  const back = <Link href="/account/orders">{en.orders}</Link>;
  if (order === "failed")
    return (
      <CustomerAccess title={en.orders}>
        {back}
        <p role="alert">
          {en.loadFailed}{" "}
          <a href={"/account/orders/detail?reference=" + reference}>
            {en.retry}
          </a>
        </p>
      </CustomerAccess>
    );
  const { address } = order;
  return (
    <CustomerAccess title={en.orders}>
      {back}
      <div className="grid gap-4 [overflow-wrap:anywhere]">
        <p>
          #{order.order_number} ·{" "}
          <strong>{en.orderStatus[order.status]}</strong>
        </p>
        <h2>{en.orderItems}</h2>
        <ul className="divide-y divide-current/20">
          {order.items.map((item, i) => (
            <li key={i} className="py-2">
              <strong>{item.title}</strong> · <bdi>{item.sku}</bdi>
              <div className="flex flex-wrap justify-between gap-2">
                <span>
                  {item.quantity} × {formatPKR(item.unit_price_minor)}
                </span>
                <strong>{formatPKR(item.line_total_minor)}</strong>
              </div>
            </li>
          ))}
        </ul>
        <h2>{en.codSummary}</h2>
        <dl>
          {(Object.keys(en.amounts) as (keyof typeof en.amounts)[]).map(
            (key) => (
              <div
                key={key}
                className="flex flex-wrap justify-between gap-2 py-1 last:border-t last:font-bold"
              >
                <dt>{en.amounts[key]}</dt>
                <dd>
                  {key === "discount_minor" && order[key] > 0 ? "−" : ""}
                  {formatPKR(order[key])}
                </dd>
              </div>
            ),
          )}
        </dl>
        <h2>{en.destination}</h2>
        <p>
          {address.recipient_name}
          <br />
          {address.address_line}
          <br />
          {address.city}, {address.region}
        </p>
        {order.shipments.length > 0 && (
          <>
            <h2>{en.tracking}</h2>
            {order.shipments.map((shipment, i) => (
              <p key={i}>
                {shipment.courier} · <bdi>{shipment.tracking_code}</bdi>
                {shipment.tracking_url && (
                  <a
                    className="ml-2"
                    href={shipment.tracking_url}
                    rel="noreferrer noopener"
                  >
                    {en.tracking}
                  </a>
                )}
              </p>
            ))}
          </>
        )}
        <h2>{en.timeline}</h2>
        <ol>
          {order.history.map((entry) => (
            <li className="border-l-2 pl-3 pb-3" key={entry.status}>
              <strong>{en.orderStatus[entry.status]}</strong>
              <br />
              <time dateTime={entry.created_at}>
                {new Date(entry.created_at).toLocaleString("en-PK", {
                  dateStyle: "medium",
                  timeStyle: "short",
                  timeZone: "Asia/Karachi",
                })}
              </time>
            </li>
          ))}
        </ol>
      </div>
    </CustomerAccess>
  );
}
