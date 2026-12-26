"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { createPortal, useFormStatus } from "react-dom";
import type { QuickProduct } from "@/app/api/quick-view/route";
import { SaveItem } from "./saved-items";
import { AddForm } from "@/components/storefront/shopping-bag";
import { Submit } from "@/components/ui/submit";
import { en } from "@/lib/en";
import { formatPKR } from "@/lib/money";
import { optionLabel } from "./collection";
import { Photo } from "./gallery";
import { swatch } from "./swatch";
import { hasSizePalette, sizeOrder } from "./variant-options";
import "./quick-view.css";

type Variant = QuickProduct["variants"][number];
type Card = {
  slug: string;
  sku: string;
  title: string;
  category: string;
  photo?: Variant["photo"];
};

export function QuickView(card: Card) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button
        ref={button}
        className="quick-trigger"
        type="button"
        aria-haspopup="dialog"
        aria-label={"Quick view " + card.title}
        title="Quick view"
        onClick={() => setOpen(true)}
      >
        <svg
          width="21"
          height="21"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.45"
          aria-hidden="true"
        >
          <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
          <circle cx="12" cy="12" r="3.2" />
        </svg>
      </button>
      {open &&
        createPortal(
          <QuickDialog
            card={card}
            onClose={() => {
              setOpen(false);
              button.current?.focus({ preventScroll: true });
            }}
          />,
          document.body,
        )}
    </>
  );
}

function QuickDialog({ card, onClose }: { card: Card; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [item, setItem] = useState<QuickProduct | "loading" | "failed">(
    "loading",
  );
  const [attempt, retry] = useState(0);
  const [sku, choose] = useState(card.sku);
  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
    const controller = new AbortController();
    async function load() {
      try {
        const result = await fetch(
          "/api/quick-view?slug=" + encodeURIComponent(card.slug),
          {
            signal: AbortSignal.any([
              controller.signal,
              AbortSignal.timeout(8000),
            ]),
            credentials: "omit",
            cache: "no-store",
          },
        );
        if (!result.ok) throw new Error();
        const data: QuickProduct = await result.json();
        if (!data.variants.some((v) => v.sku === card.sku)) throw new Error();
        if (!controller.signal.aborted) setItem(data);
      } catch {
        if (!controller.signal.aborted) setItem("failed");
      }
    }
    void load();
    return () => controller.abort();
  }, [card.slug, card.sku, attempt]);
  const product = typeof item === "object" ? item : null;
  const selected = product?.variants.find((v) => v.sku === sku);
  const image = selected ? selected.photo : card.photo;
  return (
    <dialog
      ref={dialog}
      className="quick-dialog"
      aria-label="Quick view"
      onClose={onClose}
      onClick={(event) => {
        if (event.currentTarget === event.target) dialog.current?.close();
      }}
    >
      <button
        type="button"
        className="quick-close"
        aria-label="Close quick view"
        onClick={() => dialog.current?.close()}
      >
        <svg
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          aria-hidden="true"
        >
          <path d="M5 5l14 14M5 19 19 5" />
        </svg>
      </button>
      <div className="quick-body">
        <div className="quick-photo">
          {image ? <Photo mode="main" photo={image} /> : en.imageUnavailable}
        </div>
        <div className="quick-info">
          <p className="caption">{card.category}</p>
          <h2>{product?.title ?? card.title}</h2>
          {item === "loading" && <p role="status">Checking availability…</p>}
          {item === "failed" && (
            <div>
              <p role="alert">We couldn’t load these options.</p>
              <button
                type="button"
                onClick={() => {
                  setItem("loading");
                  retry(attempt + 1);
                }}
              >
                {en.retry}
              </button>
            </div>
          )}
          {product && selected && (
            <AddForm>
              <p role="status" className="quick-price">
                {formatPKR(selected.price_minor)}
                <span>{selected.in_stock ? en.inStock : en.outOfStock}</span>
              </p>
              <Choices
                variants={product.variants}
                selected={selected}
                choose={choose}
              />
              {selected.in_stock && (
                <>
                  <input type="hidden" name="operation" value="add" />
                  <input type="hidden" name="product_slug" value={card.slug} />
                  <input type="hidden" name="item_sku" value={selected.sku} />
                  <input type="hidden" name="units" value="1" />
                  <Submit label="Add to bag" />
                </>
              )}
              <SaveItem sku={selected.sku} title={card.title} detail />
            </AddForm>
          )}
          <Link
            href={{
              pathname: "/products/" + card.slug,
              query: selected ? { sku } : {},
            }}
            prefetch={false}
          >
            View full details
          </Link>
        </div>
      </div>
    </dialog>
  );
}

function Choices({
  variants,
  selected,
  choose,
}: {
  variants: Variant[];
  selected: Variant;
  choose: (sku: string) => void;
}) {
  const { pending } = useFormStatus();
  if (!hasSizePalette(variants))
    return (
      <label>
        {en.options}
        <select
          value={selected.sku}
          onChange={(e) => choose(e.target.value)}
          disabled={pending}
        >
          {variants.map((v) => (
            <option key={v.sku} value={v.sku}>
              {optionLabel(v)}
              {!v.in_stock && " · " + en.outOfStock}
            </option>
          ))}
        </select>
      </label>
    );
  const colors = variants.filter(
    (v) => v.options.Size === selected.options.Size,
  );
  const sizes = variants
    .filter((v) => v.options.Color === selected.options.Color)
    .sort(
      (a, b) =>
        sizeOrder.indexOf(String(a.options.Size)) -
        sizeOrder.indexOf(String(b.options.Size)),
    );
  return (
    <>
      {(["Color", "Size"] as const).map((axis) => (
        <fieldset key={axis} disabled={pending}>
          <legend>{axis}</legend>
          <div className="quick-choices">
            {(axis === "Color" ? colors : sizes).map((v) => (
              <button
                key={String(v.options[axis])}
                type="button"
                aria-pressed={selected === v}
                onClick={() => choose(v.sku)}
              >
                {axis === "Color" && swatch(v.options)}
                {v.in_stock ? (
                  String(v.options[axis])
                ) : (
                  <>
                    <s>{String(v.options[axis])}</s>
                    <span className="sr-only"> {en.outOfStock}</span>
                  </>
                )}
              </button>
            ))}
          </div>
        </fieldset>
      ))}
    </>
  );
}
