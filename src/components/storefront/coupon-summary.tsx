"use client";
import { BagOffers, ShippingProgress } from "./offers";
import type { PromotionBoard } from "@/modules/cart-checkout/promotions";
import { useActionState } from "react";
import { updateCoupon } from "@/app/cart/actions";
import { en } from "@/lib/en";
import { formatPKR } from "@/lib/money";
import type {
  CouponResult,
  PreviewCoupon,
} from "@/modules/cart-checkout/coupon";

export function CouponSummary({
  board,
  slugs,
  subtotal,
  value,
  offer,
}: {
  board?: PromotionBoard;
  slugs: string[];
  subtotal: number;
  value: CouponResult;
  offer?: PreviewCoupon;
}) {
  const [problem, submit, pending] = useActionState(updateCoupon, null);
  const discount = "discount" in value ? value.discount : 0;
  const stale =
    "error" in value
      ? value.error === "coupon"
      : discount > 0 && discount >= subtotal;
  const code = !stale && "code" in value ? value.code : null;
  const gap = offer && offer.minimumMinor - subtotal;
  return (
    <div className="coupon-summary" aria-busy={pending}>
      <dl className="bag-totals">
        <div>
          <dt>{en.amounts.subtotal_minor}</dt>
          <dd>{formatPKR(subtotal)}</dd>
        </div>
        {code && (
          <div className="coupon-saving">
            <dt>Discount</dt>
            <dd>−{formatPKR(discount)}</dd>
          </div>
        )}
      </dl>
      {code || stale ? (
        <form action={submit} className="coupon-current">
          <input type="hidden" name="operation" value="remove" />
          {code ? (
            <span role="status">
              <svg
                width="18"
                height="18"
                viewBox="0 0 20 20"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                aria-hidden="true"
              >
                <circle cx="10" cy="10" r="8.5" />
                <path d="m6 10 3 3 5-6" />
              </svg>
              {code} applied
            </span>
          ) : (
            <span role="alert">This coupon no longer applies.</span>
          )}
          <button type="submit" aria-label="Remove coupon" disabled={pending}>
            {pending ? en.waiting : "Remove"}
          </button>
        </form>
      ) : (
        <>
          <form action={submit} className="coupon-entry">
            <label htmlFor="bag-coupon">Coupon code</label>
            <input type="hidden" name="operation" value="apply" />
            <div>
              <input
                id="bag-coupon"
                type="text"
                name="code"
                placeholder="Enter code"
                maxLength={32}
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                required
                aria-describedby={problem ? "coupon-error" : undefined}
              />
              <button type="submit" disabled={pending}>
                {pending ? en.waiting : "Apply"}
              </button>
            </div>
          </form>
          {offer &&
            (gap && gap > 0 ? (
              <p className="offer-shortfall">
                Add {formatPKR(gap)} more to save {formatPKR(offer.amountMinor)}{" "}
                with {offer.code}.
              </p>
            ) : (
              <form className="coupon-suggest" action={submit}>
                <input type="hidden" name="operation" value="apply" />
                <input type="hidden" name="code" value={offer.code} />
                <button type="submit" disabled={pending}>
                  Apply {offer.code}
                </button>
                <span>Save {formatPKR(offer.amountMinor)}</span>
              </form>
            ))}
        </>
      )}
      {board && !code && !stale && (
        <BagOffers
          board={board}
          subtotal={subtotal}
          slugs={slugs}
          submit={submit}
          pending={pending}
          skip={offer?.code}
        />
      )}{" "}
      {problem ? (
        <p role="alert" id="coupon-error">
          {en.couponErrors[problem]}
        </p>
      ) : (
        "error" in value &&
        !stale && <p role="alert">{en.couponErrors[value.error]}</p>
      )}
      {code && (
        <div className="discounted-total" aria-live="polite">
          <span>After discount</span>
          <b>{formatPKR(subtotal - discount)}</b>
        </div>
      )}
      {board?.threshold && !stale && !("error" in value) ? (
        <ShippingProgress
          total={subtotal - discount}
          threshold={board.threshold}
        />
      ) : (
        <p className="shipping-note">{en.shippingPending}</p>
      )}
    </div>
  );
}
