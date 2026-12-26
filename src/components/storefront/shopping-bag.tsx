"use client";
import {
  createContext,
  useContext,
  useRef,
  useState,
  useEffect,
  type ReactNode,
} from "react";
import Link from "next/link";
import { ShippingProgress } from "./offers";
import { bagSnapshot } from "@/app/shopping-actions";
import { changeCart } from "@/app/cart/actions";
import { formatPKR } from "@/lib/money";
import { en } from "@/lib/en";
import { Photo } from "./gallery";
import { optionLabel } from "./option-label";

type Bag = Awaited<ReturnType<typeof bagSnapshot>>;
const Context = createContext<{
  open: (form?: FormData) => void;
  count: number | null;
  busy: boolean;
} | null>(null);
export const useBag = () => useContext(Context)!;
export function BagProvider({
  children,
  count,
}: {
  children: ReactNode;
  count: number | null;
}) {
  const [data, setData] = useState<Bag>();
  const [busy, setBusy] = useState(false);
  const [actual, setActual] = useState<number>();
  const lock = useRef(false);
  const dialog = useRef<HTMLDialogElement>(null);
  async function open(form?: FormData) {
    if (lock.current) {
      if (!dialog.current?.open) dialog.current?.showModal();
      return;
    }
    lock.current = true;
    setBusy(true);
    setData(undefined);
    if (!dialog.current?.open) dialog.current?.showModal();
    try {
      const bag = await bagSnapshot(form);
      setData(bag);
      if ("items" in bag)
        setActual(bag.items.reduce((n, line) => n + line.quantity, 0));
    } catch {
      setData({ error: "failed" });
    } finally {
      setBusy(false);
      lock.current = false;
    }
  }
  function close() {
    dialog.current?.close();
  }
  return (
    <Context.Provider value={{ open, count: actual ?? count, busy }}>
      {children}
      <dialog
        ref={dialog}
        aria-label="Shopping bag"
        className="shop-drawer"
        onClick={(e) => {
          if (e.target === e.currentTarget) close();
        }}
      >
        <div className="drawer-body">
          <div className="drawer-top">
            <h2>Shopping bag</h2>
            <button type="button" aria-label="Close bag" onClick={close}>
              &times;
            </button>
          </div>
          {busy && <p role="status">Checking your bag&hellip;</p>}
          {data &&
            ("error" in data ? (
              <p role="alert">{en.cartErrors[data.error]}</p>
            ) : data.items.length === 0 ? (
              <p>{en.emptyCart}</p>
            ) : (
              <>
                <ul>
                  {data.items.map((line) => (
                    <li className="drawer-item" key={line.id}>
                      <div>
                        {line.photo && <Photo photo={line.photo} mode="bag" />}
                      </div>
                      <div>
                        <b>{line.title ?? "Unavailable item"}</b>
                        {line.options && line.sku && (
                          <p>
                            {optionLabel({
                              options: line.options,
                              sku: line.sku,
                            })}
                          </p>
                        )}
                        <p>
                          {line.quantity} &times;{" "}
                          {line.price !== null
                            ? formatPKR(line.price)
                            : "Unavailable"}
                        </p>
                        {!line.available && (
                          <p role="alert">Review stock in your bag.</p>
                        )}
                        <button
                          className="text-link"
                          type="button"
                          aria-label={"Remove " + (line.sku ?? "item")}
                          onClick={() => {
                            const f = new FormData();
                            f.set("operation", "remove");
                            f.set("item_id", line.id);
                            void open(f);
                          }}
                        >
                          Remove
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
                {data.total !== null && (
                  <div className="drawer-total">
                    <span>Subtotal</span>
                    <b>{formatPKR(data.total)}</b>
                  </div>
                )}
                <p className="drawer-note">
                  Before coupons and delivery. Edit quantities or apply a coupon
                  in your bag.
                </p>
                {data.shipping && <ShippingProgress {...data.shipping} />}
              </>
            ))}
          <div className="drawer-foot">
            {!busy && (
              <Link
                href="/cart"
                prefetch={false}
                className="drawer-primary"
                onClick={close}
              >
                View bag
              </Link>
            )}
            {data &&
              "items" in data &&
              data.items.length > 0 &&
              data.total !== null && (
                <Link href="/checkout" prefetch={false} onClick={close}>
                  Cash on delivery checkout
                </Link>
              )}
            <button type="button" onClick={close}>
              Continue shopping
            </button>
          </div>
        </div>
      </dialog>
    </Context.Provider>
  );
}
export function AddForm({
  children,
  className,
  id,
}: {
  children: ReactNode;
  className?: string;
  id?: string;
}) {
  const { open } = useBag();
  return (
    <form
      className={className}
      id={id}
      action={changeCart}
      onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        event.currentTarget.closest("dialog")?.close();
        open(form);
      }}
    >
      {children}
    </form>
  );
}
export function MobileBuy({
  price,
  variant,
}: {
  price: number;
  variant: string;
}) {
  const [visible, setVisible] = useState(false);
  const { busy } = useBag();
  useEffect(() => {
    const el = document.getElementById("buy-product");
    if (!el || !("IntersectionObserver" in window)) return;
    const observer = new IntersectionObserver(
      ([entry]) => setVisible(!entry.isIntersecting),
      { rootMargin: "-70px 0px 0px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return visible ? (
    <div className="mobile-buy">
      <div>
        <b>{formatPKR(price)}</b> each
        <p>{variant}</p>
      </div>
      <button type="submit" form="buy-product" disabled={busy}>
        Add to bag
      </button>
    </div>
  ) : null;
}
