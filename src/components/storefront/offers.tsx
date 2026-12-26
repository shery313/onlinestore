"use client";
import Link from "next/link";
import { useState, useEffect } from "react";
import type { PromotionBoard } from "@/modules/cart-checkout/promotions";
import { formatPKR } from "@/lib/money";
import { CopyCode } from "./copy-code";

type Offer = PromotionBoard["offers"][number];
function label(o: Offer) {
  return o.percent ? o.percent + "%" : formatPKR(o.amount!);
}
function useLiveOffers(offers: Offer[]) {
  const [asOf, update] = useState<number>();
  useEffect(() => {
    const dates = offers
      .map((o) => Date.parse(o.ends))
      .filter((t) => t > (asOf ?? 0));
    if (!dates.length) return;
    const timer = setTimeout(
      () => update(Date.now()),
      Math.max(10, Math.min(86400000, Math.min(...dates) - Date.now() + 1)),
    );
    return () => clearTimeout(timer);
  }, [offers, asOf]);
  return offers.filter((o) => asOf === undefined || Date.parse(o.ends) > asOf);
}
function Countdown({ ends }: { ends: string }) {
  const [now, setNow] = useState<number>();
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, []);
  const seconds =
    now === undefined
      ? null
      : Math.max(0, Math.ceil((Date.parse(ends) - now) / 1000));
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    <time dateTime={ends} role="timer">
      {seconds === null
        ? "Ends " +
          new Date(ends).toISOString().slice(0, 16).replace("T", " ") +
          " UTC"
        : seconds === 0
          ? "Offer ended"
          : "Ends in " +
            (seconds >= 86400 ? Math.floor(seconds / 86400) + "d " : "") +
            pad(Math.floor(seconds / 3600) % 24) +
            ":" +
            pad(Math.floor(seconds / 60) % 60) +
            ":" +
            pad(seconds % 60)}
    </time>
  );
}
function Pair({ offer }: { offer: Offer }) {
  return offer.pair.length ? (
    <p>
      Buy{" "}
      {offer.pair.map((p, i) => (
        <span key={p.slug}>
          {i ? " + " : ""}
          <Link href={"/products/" + p.slug} prefetch={false}>
            {p.title}
          </Link>
        </span>
      ))}
    </p>
  ) : null;
}
export function Offers({ board }: { board: PromotionBoard }) {
  const current = useLiveOffers(board.offers);
  if (!current.length) return null;
  return (
    <section className="wrap sale-shelf" aria-label="Current offers">
      <div className="sale-heading">
        <h2>Current offers</h2>
        <p>One code per order. Apply in your bag.</p>
      </div>
      <div className="sale-grid">
        {current.map((o) => (
          <article key={o.code}>
            <div className="sale-top">
              <span className="caption">
                {o.pair.length ? "Bundle offer" : "Limited offer"}
              </span>
              <Countdown ends={o.ends} />
            </div>
            <h3>{label(o)} off</h3>
            <Pair offer={o} />
            <div className="sale-bottom">
              <span>Orders from {formatPKR(o.minimum)}</span>
              <CopyCode code={o.code} />
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
export function BagOffers({
  board,
  subtotal,
  slugs,
  submit,
  pending,
  skip,
}: {
  board: PromotionBoard;
  subtotal: number;
  slugs: string[];
  submit: (form: FormData) => void;
  pending: boolean;
  skip?: string;
}) {
  return useLiveOffers(board.offers)
    .filter((o) => o.code !== skip)
    .map((o) => {
      const missing = o.pair.some((p) => !slugs.includes(p.slug));
      return (
        <div className="bag-event" key={o.code}>
          <p>
            <b>{label(o)} off</b> from {formatPKR(o.minimum)}
          </p>
          <Pair offer={o} />
          {missing || subtotal < o.minimum ? (
            <span>
              Code {o.code} requires{" "}
              {missing ? "both pieces" : "a higher subtotal"}.
            </span>
          ) : (
            <form action={submit}>
              <input type="hidden" name="operation" value="apply" />
              <input type="hidden" name="code" value={o.code} />
              <button type="submit" disabled={pending}>
                Apply {o.code}
              </button>
            </form>
          )}
        </div>
      );
    });
}
export function ShippingProgress({
  total,
  threshold,
}: {
  total: number;
  threshold: number;
}) {
  const remaining = threshold - total;
  return (
    <div className="delivery-progress">
      <p role="status">
        {remaining > 0
          ? "Spend " + formatPKR(remaining) + " more for free delivery."
          : "You qualify for free delivery."}
      </p>
      <progress
        max={threshold}
        value={Math.min(total, threshold)}
        aria-label="Progress towards free delivery"
      />
      <small>After discounts, in supported areas.</small>
    </div>
  );
}
