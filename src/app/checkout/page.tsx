import { promotions } from "@/modules/cart-checkout/promotions";
import Link from "next/link";
import { randomUUID } from "node:crypto";
import { en } from "@/lib/en";
import { previewDelivery } from "@/modules/cart-checkout/checkout";
import { cart, subtotal } from "@/modules/cart-checkout/cart";
import { CheckoutForm } from "@/components/storefront/checkout-form";
import { CouponSummary } from "@/components/storefront/coupon-summary";
import { Photo } from "@/components/storefront/gallery";
import { optionLabel } from "@/components/storefront/collection";
import { cartCoupon, currentOffer } from "@/modules/cart-checkout/coupon";
import { variantPhotos } from "@/modules/catalog/read";
import { formatPKR } from "@/lib/money";
export const dynamic = "force-dynamic";
export const metadata = { title: en.checkout };
export default async function Checkout() {
  const result = await cart();
  const items = "items" in result ? result.items : [];
  const total = subtotal(items);
  const [coupon, photos] = await Promise.all([
    items.length && total !== null ? cartCoupon() : null,
    variantPhotos(items).catch(() => null),
  ]);
  return (
    <main id="main" className="identity purchase" tabIndex={-1}>
      <nav className="purchase-nav" aria-label="Checkout">
        <Link href="/" className="wordmark">
          {en.store}
        </Link>
        <Link href="/cart">← {en.cart}</Link>
      </nav>
      <section>
        <h1>{en.checkout}</h1>
        <CheckoutForm
          requestId={randomUUID()}
          sample={previewDelivery(process.env)}
          blocked={
            "error" in result
              ? en.cartErrors.failed
              : !result.items.length
                ? en.emptyCart
                : total === null
                  ? en.cartReview
                  : null
          }
        >
          {coupon && total !== null && (
            <div className="bag-summary checkout-summary">
              <h2>Order summary</h2>
              <ul>
                {items.map((item) => {
                  const photo = item.sku && photos?.get(item.sku);
                  return (
                    <li key={item.id}>
                      {photo && (
                        <div className="checkout-thumb">
                          <Photo photo={photo} mode="bag" />
                        </div>
                      )}
                      <div>
                        <p>{item.title}</p>
                        {item.sku && item.options && (
                          <p className="variant-caption">
                            {optionLabel({
                              sku: item.sku,
                              options: item.options,
                            })}
                          </p>
                        )}
                        {item.price !== null && (
                          <p>
                            {item.quantity} × {formatPKR(item.price)}
                          </p>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
              <CouponSummary
                subtotal={total}
                value={coupon}
                offer={await currentOffer()}
                board={await promotions()}
                slugs={(items ?? []).map((line) => line.slug ?? "")}
              />
            </div>
          )}
        </CheckoutForm>
      </section>
    </main>
  );
}
