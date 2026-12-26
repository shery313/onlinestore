import { promotions } from "@/modules/cart-checkout/promotions";
import Link from "next/link";
import { Header } from "@/components/storefront/header";
import { Photo } from "@/components/storefront/gallery";
import { swatch } from "@/components/storefront/swatch";
import { optionLabel } from "@/components/storefront/collection";
import { Submit } from "@/components/ui/submit";
import { en } from "@/lib/en";
import { formatPKR } from "@/lib/money";
import { cart, subtotal } from "@/modules/cart-checkout/cart";
import { variantPhotos } from "@/modules/catalog/read";
import { cartCoupon, currentOffer } from "@/modules/cart-checkout/coupon";
import { CouponSummary } from "@/components/storefront/coupon-summary";
import { changeCart } from "./actions";

export const dynamic = "force-dynamic";
export const metadata = { title: en.cart };
export default async function CartPage({ searchParams }: PageProps<"/cart">) {
  const result = await cart();
  const { error } = await searchParams;
  const message =
    "error" in result
      ? en.cartErrors[result.error]
      : typeof error === "string" && Object.hasOwn(en.cartErrors, error)
        ? en.cartErrors[error as keyof typeof en.cartErrors]
        : null;
  const items = "items" in result ? result.items : null;
  const total = items && subtotal(items);
  const [photos, coupon] = await Promise.all([
    variantPhotos(items ?? []).catch(() => null),
    items?.length && total !== null ? cartCoupon() : null,
  ]);
  return (
    <div className="frame">
      <Header
        count={items?.reduce((sum, row) => sum + row.quantity, 0) ?? null}
      >
        <main id="main" tabIndex={-1}>
          <h1>{en.cart}</h1>
          {message && (
            <p className="mb-4 rounded-xl border p-4" role="alert">
              {message}
            </p>
          )}
          {!items ? (
            <form action="/cart">
              <button type="submit">{en.retry}</button>
            </form>
          ) : !items.length ? (
            <div className="display">
              <h2>{en.emptyCart}</h2>
            </div>
          ) : (
            <div className="grid items-start gap-8 lg:grid-cols-[2fr_1fr]">
              <ul className="divide-y divide-[var(--line)] border-y border-[var(--line)]">
                {items.map((item) => {
                  const amount = subtotal([item]);
                  const photo = item.sku && photos?.get(item.sku);
                  return (
                    <li key={item.id} className="bag-line">
                      {photo && (
                        <div className="bag-photo">
                          <Photo photo={photo} mode="bag" />
                        </div>
                      )}
                      <div>
                        <h2>
                          {item.slug && item.sku ? (
                            <Link
                              href={{
                                pathname: "/products/" + item.slug,
                                query: { sku: item.sku },
                              }}
                            >
                              {item.title}
                            </Link>
                          ) : (
                            en.cartUnavailable
                          )}
                        </h2>
                        {item.sku && item.options && (
                          <p className="variant-caption">
                            {swatch(item.options)}
                            {optionLabel({
                              sku: item.sku,
                              options: item.options,
                            })}
                          </p>
                        )}
                        {item.price !== null && (
                          <div className="mt-3 flex flex-wrap justify-between gap-x-3">
                            <span>
                              {item.quantity} × {formatPKR(item.price)}
                            </span>
                            {amount !== null && <b>{formatPKR(amount)}</b>}
                          </div>
                        )}
                        {!item.available && item.title && (
                          <p role="status">{en.quantityUnavailable}</p>
                        )}
                      </div>
                      <div className="bag-actions">
                        {item.title && (
                          <form
                            action={changeCart}
                            className="cart-controls"
                            key={item.quantity}
                          >
                            <input
                              type="hidden"
                              name="operation"
                              value="update"
                            />
                            <input
                              type="hidden"
                              name="item_id"
                              value={item.id}
                            />
                            <label>
                              {en.quantity}
                              <input
                                type="number"
                                name="units"
                                min="1"
                                max="99"
                                defaultValue={item.quantity}
                                required
                                aria-label={en.quantity + " · " + item.sku}
                              />
                            </label>
                            <Submit label={en.updateCart} />
                          </form>
                        )}
                        <form
                          action={changeCart}
                          aria-label={
                            en.removeItem +
                            " · " +
                            (item.sku ?? en.cartUnavailable)
                          }
                        >
                          <input
                            type="hidden"
                            name="operation"
                            value="remove"
                          />
                          <input type="hidden" name="item_id" value={item.id} />
                          <Submit label={en.removeItem} />
                        </form>
                      </div>
                    </li>
                  );
                })}
              </ul>
              <section className="bag-summary bg-[var(--wash)] p-6">
                <h2>Order summary</h2>
                {total !== null && coupon ? (
                  <CouponSummary
                    subtotal={total}
                    value={coupon}
                    offer={await currentOffer()}
                    board={await promotions()}
                    slugs={(items ?? []).map((line) => line.slug ?? "")}
                  />
                ) : (
                  <p role="alert">{en.cartReview}</p>
                )}
                {total !== null && (
                  <Link
                    className="editorial-button w-full text-center no-underline"
                    href="/checkout"
                    prefetch={false}
                  >
                    {en.checkout}
                  </Link>
                )}
              </section>
            </div>
          )}
          <div className="py-6">
            <Link href="/">{en.continueShopping}</Link>
          </div>
        </main>
      </Header>
    </div>
  );
}
