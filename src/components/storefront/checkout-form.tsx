"use client";
import { useActionState, useState, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import Link from "next/link";
import { en } from "@/lib/en";
import { formatPKR } from "@/lib/money";
import { submitCheckout } from "@/app/checkout/actions";
import { Submit } from "@/components/ui/submit";
import type { CheckoutState } from "@/modules/cart-checkout/checkout";

const fields = [
  ["recipient_name", en.recipient_name, "name", 120],
  ["phone", en.phone, "tel", 32],
  ["address_line", en.address_line, "street-address", 500],
  ["city", en.city, "address-level2", 120],
  ["region", en.region, "address-level1", 120],
  ["email", en.optionalEmail, "email", 254],
  ["notes", en.deliveryNotes, "off", 500],
] as const;
export function CheckoutForm({
  requestId,
  blocked,
  sample,
  children,
}: {
  requestId: string;
  blocked: string | null;
  sample?: CheckoutState["delivery"];
  children?: ReactNode;
}) {
  const [state, action] = useActionState<CheckoutState, FormData>(
    submitCheckout,
    {},
  );
  const [id] = useState(requestId);
  const { review, delivery, receipt, error } = state;
  if (receipt)
    return (
      <div className="purchase-complete" role="status">
        <svg
          width="46"
          height="46"
          viewBox="0 0 48 48"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          aria-hidden="true"
        >
          <circle cx="24" cy="24" r="22" />
          <path d="m14 24 7 7 14-15" />
        </svg>
        <h2>{en.orderReceived}</h2>
        <p>#{receipt.reference}</p>
        <p>{en.orderStatus[receipt.status as keyof typeof en.orderStatus]}</p>
        <p>{en.unpaid}</p>
        <Link href="/">{en.continueShopping}</Link>
      </div>
    );
  if (blocked && !error && !review) return <p role="alert">{blocked}</p>;
  return (
    <>
      {sample && (
        <p role="note">
          Preview order with a sample address. No delivery will be sent.
        </p>
      )}
      {error && <p role="alert">{en.checkoutErrors[error]}</p>}
      {review && delivery ? (
        <form action={action} className="purchase-review">
          <input
            type="hidden"
            name="request_id"
            value={state.requestId ?? id}
          />
          <input type="hidden" name="quote" value={review.quote} />
          {fields.map(([key]) => (
            <input key={key} type="hidden" name={key} value={delivery[key]} />
          ))}
          <h2>{en.destination}</h2>
          <p>
            {delivery.recipient_name} · {delivery.phone}
            <br />
            {delivery.address_line}, {delivery.city}, {delivery.region}
          </p>
          {delivery.email && <p>{delivery.email}</p>}
          {delivery.notes && <p>{delivery.notes}</p>}
          <h2>{en.orderItems}</h2>
          <ul>
            {review.items.map((row) => (
              <li key={row.sku} className="border-b py-2">
                {row.title} · {row.sku}
                <br />
                {row.quantity} × {formatPKR(row.price)}
              </li>
            ))}
          </ul>
          <dl>
            {(
              [
                [en.amounts.subtotal_minor, formatPKR(review.subtotal)],
                ...(review.coupon
                  ? [
                      [
                        en.amounts.discount_minor + " · " + review.coupon,
                        "−" + formatPKR(review.discount),
                      ] as const,
                    ]
                  : []),
                [review.method, formatPKR(review.fee)],
                [en.amounts.total_minor, formatPKR(review.total)],
              ] as const
            ).map(([label, value], index) => (
              <div
                key={index}
                className="flex flex-wrap justify-between gap-2 py-1 last:font-bold"
              >
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          <p>{en.unpaid}</p>
          <Decision editable={!sample} />
        </form>
      ) : (
        <div className="purchase-layout">
          <form action={action} className="delivery-fields">
            <h2>Delivery details</h2>
            <input type="hidden" name="request_id" value={id} />
            <input type="hidden" name="action_type" value="review" />
            {fields.map(([key, label, autoComplete, maxLength]) => (
              <label key={key}>
                {label}
                <input
                  name={key}
                  readOnly={!!sample}
                  defaultValue={sample?.[key] ?? delivery?.[key] ?? ""}
                  type={
                    key === "phone" ? "tel" : key === "email" ? "email" : "text"
                  }
                  autoComplete={sample ? "off" : autoComplete}
                  required={key !== "email" && key !== "notes"}
                  maxLength={maxLength}
                />
              </label>
            ))}
            <Submit label={en.reviewOrder} />
          </form>
          {children}
        </div>
      )}
    </>
  );
}
function Decision({ editable }: { editable: boolean }) {
  const { pending } = useFormStatus();
  return (
    <>
      <button disabled={pending} name="action_type" value="place" type="submit">
        {pending ? en.waiting : en.placeOrder}
      </button>
      <button disabled={pending} name="action_type" value="edit" type="submit">
        {editable ? en.editDelivery : "Back to checkout"}
      </button>
    </>
  );
}
