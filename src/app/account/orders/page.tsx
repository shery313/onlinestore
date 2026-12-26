import Link from "next/link";
import { CustomerAccess } from "@/components/storefront/customer-access";
import { requireCustomer } from "@/modules/customers/access";
import { en } from "@/lib/en";
import { formatPKR } from "@/lib/money";

export const dynamic = "force-dynamic";
export const metadata = { title: en.orders };
export default async function Orders({
  searchParams,
}: PageProps<"/account/orders">) {
  const { orders } = await requireCustomer("read");
  const result = await orders.list((await searchParams).page);
  return (
    <CustomerAccess title={en.orders}>
      <Link href="/account">{en.account}</Link>
      {!result ? (
        <p role="alert">
          {en.loadFailed} <a href="">{en.retry}</a>
        </p>
      ) : (
        <>
          {!result.rows.length ? (
            <p>{en.noOrders}</p>
          ) : (
            <ul className="divide-y divide-current/20">
              {result.rows.map((row) => (
                <li className="py-4" key={row.order_number}>
                  <Link
                    href={
                      "/account/orders/detail?reference=" + row.order_number
                    }
                    prefetch={false}
                  >
                    #{row.order_number}
                  </Link>
                  <p>
                    <time dateTime={row.created_at}>
                      {new Date(row.created_at).toLocaleDateString("en-PK", {
                        dateStyle: "medium",
                        timeZone: "Asia/Karachi",
                      })}
                    </time>
                  </p>
                  <div className="flex flex-wrap justify-between gap-2">
                    <strong>{en.orderStatus[row.status]}</strong>
                    <span>{formatPKR(row.total_minor)}</span>
                  </div>
                </li>
              ))}
            </ul>
          )}
          <nav className="flex gap-6">
            {result.page > 1 && (
              <Link href={"?page=" + (result.page - 1)}>{en.previous}</Link>
            )}
            {result.more && (
              <Link href={"?page=" + (result.page + 1)}>{en.next}</Link>
            )}
          </nav>
        </>
      )}
    </CustomerAccess>
  );
}
