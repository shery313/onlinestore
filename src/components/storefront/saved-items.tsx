"use client";
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import Link from "next/link";
import type { Preferences, Preference } from "@/modules/catalog/wishlist";
import { updateSaved, loadCards } from "@/app/shopping-actions";
import { formatPKR } from "@/lib/money";
import { Photo } from "./gallery";
import { optionLabel } from "./option-label";

const guestKey = "store.wishlist.v1";
const changed = "store:saved";
function subscribe(cb: () => void) {
  window.addEventListener("storage", cb);
  window.addEventListener(changed, cb);
  return () => {
    window.removeEventListener("storage", cb);
    window.removeEventListener(changed, cb);
  };
}
function readGuest() {
  try {
    return localStorage.getItem(guestKey);
  } catch {
    return null;
  }
}
function keys(value: string | null, limit: number): string[] {
  try {
    const data: unknown = JSON.parse(value ?? "[]");
    if (Array.isArray(data))
      return [
        ...new Set(
          data.filter(
            (v): v is string =>
              typeof v === "string" &&
              /^[A-Za-z0-9][A-Za-z0-9._/-]{0,79}$/.test(v),
          ),
        ),
      ].slice(0, limit);
  } catch {}
  return [];
}
const Saved = createContext<{
  items: Preference[];
  scope?: string;
  toggle: (item: Preference) => void;
  busy: boolean;
  open: () => void;
} | null>(null);
export function SavedProvider({
  children,
  initial,
}: {
  children: ReactNode;
  initial: Preferences | null;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const raw = useSyncExternalStore(subscribe, readGuest, () => null);
  const [account, setAccount] = useState(initial);
  const guest = account?.scope === "guest";
  const items = guest
    ? keys(raw, 30).map((sku) => ({ id: sku, sku }))
    : (account?.items ?? []);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => setMessage(""), 3200);
    return () => clearTimeout(timer);
  }, [message]);
  function open() {
    setShown(true);
    dialog.current?.showModal();
  }
  function close() {
    dialog.current?.close();
  }
  async function toggle(item: Preference) {
    if (busy) return;
    setMessage("");
    const exists = items.some((r) => r.id === item.id);
    if (!account) {
      setMessage("Wishlist unavailable. Refresh to retry.");
      return;
    }
    if (!exists && items.length >= 30) {
      setMessage("Wishlist full. Remove a saved item first.");
      return;
    }
    setBusy(true);
    try {
      if (guest) {
        const next = exists
          ? items.filter((r) => r.id !== item.id)
          : [item, ...items];
        localStorage.setItem(guestKey, JSON.stringify(next.map((i) => i.sku)));
        window.dispatchEvent(new Event(changed));
      } else {
        const result = await updateSaved(
          exists
            ? { op: "remove", id: item.id }
            : { op: "save", sku: item.sku },
          account.scope,
        );
        if (!result || result.scope !== account.scope) throw new Error();
        setAccount(result);
      }
      setMessage(exists ? "Removed from wishlist" : "Saved to wishlist");
    } catch {
      setMessage(
        "Could not update wishlist. Check your connection or browser storage and retry.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <Saved.Provider
      value={{ items, scope: account?.scope, toggle, busy, open }}
    >
      {children}
      {message && !shown && (
        <button
          type="button"
          className="saved-toast"
          onClick={() => {
            if (message === "Saved to wishlist") open();
            setMessage("");
          }}
        >
          <span role="status">{message}</span>{" "}
          {message === "Saved to wishlist" ? <u>View</u> : <span>&times;</span>}
        </button>
      )}
      <dialog
        ref={dialog}
        className="shop-drawer"
        aria-label="Wishlist"
        onClose={() => {
          setShown(false);
          setMessage("");
        }}
        onClick={(e) => {
          if (e.target === e.currentTarget) close();
        }}
      >
        <div className="drawer-body">
          <div className="drawer-top">
            <h2>Wishlist</h2>
            <button type="button" aria-label="Close wishlist" onClick={close}>
              &times;
            </button>
          </div>
          {!account ? (
            <p role="alert">Wishlist unavailable. Refresh to retry.</p>
          ) : (
            <>
              <p className="drawer-note">
                {guest
                  ? "Saved in this browser only."
                  : "Saved to your account."}
              </p>
              {message && <p role="status">{message}</p>}
              {!items.length ? (
                <p>Select the heart on a product to save its color and size.</p>
              ) : (
                shown && <CardList items={items} close={close} remove />
              )}
            </>
          )}
          <div className="drawer-foot">
            <button className="drawer-primary" type="button" onClick={close}>
              Continue shopping
            </button>
          </div>
        </div>
      </dialog>
    </Saved.Provider>
  );
}
function Heart({ filled }: { filled: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="22"
      height="22"
      aria-hidden="true"
      fill={filled ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth="1.55"
      strokeLinejoin="round"
    >
      <path d="M12 21 3.6 12.6C-2 6.8 5.7-.5 12 6.3 18.3-.5 26 6.8 20.4 12.6Z" />
    </svg>
  );
}
export function WishlistLink({ mobile = false }: { mobile?: boolean }) {
  const { items, open } = useContext(Saved)!;
  return (
    <button
      type="button"
      aria-label="Wishlist"
      className={mobile ? "menu-saved" : "mast-saved"}
      aria-haspopup="dialog"
      onClick={(e) => {
        e.currentTarget.closest("dialog")?.close();
        open();
      }}
    >
      <Heart filled={!!items.length} />
      {mobile && "Wishlist (" + items.length + ")"}
    </button>
  );
}
export function SaveItem({
  sku,
  title,
  detail = false,
}: {
  sku: string;
  title: string;
  detail?: boolean;
}) {
  const { items, busy, toggle } = useContext(Saved)!;
  const match = items.find((i) => i.sku === sku);
  return (
    <button
      type="button"
      aria-pressed={!!match}
      aria-label={"Wishlist " + title + " " + sku}
      className={detail ? "save-detail" : "save-heart"}
      disabled={busy}
      onClick={() => toggle(match ?? { sku, id: sku })}
    >
      <Heart filled={!!match} />
      {detail && (match ? "Saved to wishlist" : "Save to wishlist")}
    </button>
  );
}
type Cards = Awaited<ReturnType<typeof loadCards>>;
function CardList({
  items,
  close,
  remove = false,
}: {
  items: Preference[];
  close?: () => void;
  remove?: boolean;
}) {
  const { toggle, busy } = useContext(Saved)!;
  const query = JSON.stringify(items.flatMap((i) => (i.sku ? [i.sku] : [])));
  const [data, setData] = useState<{ key: string; cards: Cards }>();
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let live = true;
    const skus: string[] = JSON.parse(query);
    const request = skus.length ? loadCards(skus) : Promise.resolve([]);
    request
      .catch(() => null)
      .then((cards) => {
        if (live) setData({ key: query, cards });
      });
    return () => {
      live = false;
    };
  }, [query, attempt]);
  if (!data || data.key !== query)
    return <p role="status">Loading items&hellip;</p>;
  const cards = data.cards;
  if (!cards)
    return (
      <p role="alert">
        Could not load items.{" "}
        <button
          className="text-link"
          onClick={() => {
            setData(undefined);
            retry(attempt + 1);
          }}
        >
          Retry
        </button>
      </p>
    );
  return (
    <ul className={remove ? "saved-list" : "recent-list"}>
      {items.map((item) => {
        const card = cards.find((c) => c && c.sku === item.sku);
        if (!card && !remove) return null;
        return (
          <li key={item.id}>
            {card ? (
              <Link
                prefetch={false}
                onClick={close}
                href={{
                  pathname: "/products/" + card.slug,
                  query: { sku: card.sku },
                }}
              >
                <div>
                  {card.media[0] && <Photo photo={card.media[0]} mode="card" />}
                </div>
                <div>
                  <b>{card.title}</b>
                  <p>{optionLabel(card)}</p>
                  <p>
                    {formatPKR(card.price_minor)}
                    {!card.in_stock && " / Sold out"}
                  </p>
                </div>
              </Link>
            ) : (
              <p>Item unavailable</p>
            )}
            {remove && (
              <button
                type="button"
                className="text-link"
                disabled={busy}
                aria-label={"Remove " + (item.sku ?? "unavailable item")}
                onClick={() => toggle(item)}
              >
                Remove
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}
export function Recent({ sku }: { sku?: string }) {
  const { scope } = useContext(Saved)!;
  const key = scope ? "store.recent.v1." + scope : null;
  const [history, setHistory] = useState<string[]>([]);
  useEffect(() => {
    if (!key) return;
    try {
      const list = keys(sessionStorage.getItem(key), 6);
      const next = sku
        ? [sku, ...list.filter((v) => v !== sku)].slice(0, 6)
        : list;
      if (sku) sessionStorage.setItem(key, JSON.stringify(next));
      const handle = requestAnimationFrame(() => setHistory(next));
      return () => cancelAnimationFrame(handle);
    } catch {}
  }, [key, sku]);
  const items = history
    .filter((v) => v !== sku)
    .map((v) => ({ id: v, sku: v }));
  if (!key || !items.length) return null;
  return (
    <section className="recent-section" aria-labelledby="recent-heading">
      <div className="shelf-title">
        <h2 id="recent-heading">Recently viewed</h2>
        <button
          className="text-link"
          onClick={() => {
            try {
              sessionStorage.removeItem(key);
            } catch {}
            setHistory([]);
          }}
        >
          Clear history
        </button>
      </div>
      <CardList items={items} />
    </section>
  );
}
