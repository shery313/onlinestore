import Link from "next/link";
import { redirect } from "next/navigation";
import { en } from "@/lib/en";
import { readInventory } from "@/modules/inventory/read";

export const dynamic = "force-dynamic";
export const metadata = { title: en.inventory };

export default async function Inventory({
  searchParams,
}: PageProps<"/admin/inventory">) {
  const result = await readInventory((await searchParams).page);
  if (!result) redirect("/admin");
  return (
    <div className="staff">
      <nav>
        <strong>{en.staffArea}</strong>
        <Link href="/admin">{en.admin}</Link>
      </nav>
      <main id="main" tabIndex={-1}>
        <h1>{en.inventory}</h1>
        {result.failed ? (
          <p role="alert">
            {en.inventoryError} <a href="/admin/inventory">{en.retry}</a>
          </p>
        ) : (
          <>
            <p>{en.inventoryDescription}</p>
            {result.rows.length === 0 ? (
              <p className="my-6">{en.inventoryEmpty}</p>
            ) : (
              <table className="stock-table">
                <thead>
                  <tr>
                    {[en.sku, en.onHand, en.reserved, en.available].map(
                      (label) => (
                        <th key={label} scope="col">
                          {label}
                        </th>
                      ),
                    )}
                  </tr>
                </thead>
                <tbody>
                  {result.rows.map((row) => (
                    <tr key={row.variant_id}>
                      <th scope="row" className="wrap-anywhere">
                        <Link
                          prefetch={false}
                          href={
                            "/admin/inventory/item?variant=" + row.variant_id
                          }
                        >
                          {row.product_variants.sku}
                        </Link>
                        {row.low_stock_threshold !== null &&
                          row.available_qty <= row.low_stock_threshold && (
                            <span className="mt-1 block w-fit rounded-md bg-amber-100 px-2 py-1 text-xs text-amber-950">
                              Low stock
                            </span>
                          )}
                      </th>
                      <td>{row.on_hand_qty}</td>
                      <td>{row.reserved_qty}</td>
                      <td>{row.available_qty}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <div className="flex flex-wrap gap-6">
              {result.page > 1 && (
                <Link href={"/admin/inventory?page=" + (result.page - 1)}>
                  {en.previous}
                </Link>
              )}
              {result.more && (
                <Link href={"/admin/inventory?page=" + (result.page + 1)}>
                  {en.next}
                </Link>
              )}
            </div>
          </>
        )}
      </main>
    </div>
  );
}
