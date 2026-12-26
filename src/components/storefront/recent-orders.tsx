import Link from "next/link";
import { en } from "@/lib/en";
import { formatPKR } from "@/lib/money";
import type { OrderSummary } from "@/modules/orders/read";

export function RecentOrders({ rows }: { rows: OrderSummary[] | null }) {
  return (
    <div className="recent-orders">
      <h2>Recent orders</h2>
      {!rows ? (
        <p role="alert">
          {en.orderFailed} <a href="/account">{en.retry}</a>
        </p>
      ) : rows.length === 0 ? (
        <p>
          {en.noOrders} <Link href="/">Explore the collection</Link>
        </p>
      ) : (
        <>
          <ul>
            {rows.map((row) => (
              <li key={row.order_number}>
                <Link
                  prefetch={false}
                  href={"/account/orders/detail?reference=" + row.order_number}
                >
                  <strong>{en.orderStatus[row.status]}</strong>
                  <time dateTime={row.created_at}>
                    {new Date(row.created_at).toLocaleDateString("en-PK", {
                      dateStyle: "medium",
                      timeZone: "Asia/Karachi",
                    })}
                  </time>
                  <bdi>#{row.order_number}</bdi>
                  <span>{formatPKR(row.total_minor)}</span>
                  <span className="order-action">
                    {row.status === "shipped" ? "Track order" : "View details"}{" "}
                    <span aria-hidden="true">→</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          <Link href="/account/orders">View all orders</Link>
        </>
      )}
    </div>
  );
}
