"use client";
import { DiscoveryPanel } from "./discovery-panel";
import { useBag } from "./shopping-bag";
import { WishlistLink } from "./saved-items";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useRef, useState } from "react";
import { en } from "@/lib/en";
import { looks } from "./campaign";

const icons = {
  search: "M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0ZM15 15l6 6",
  account: "M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4 21a8 8 0 0 1 16 0",
  bag: "M4 8h16l1 13H3L4 8ZM8 9V6a4 4 0 0 1 8 0v3",
  menu: "M2 8h20M2 16h20",
  close: "M5 5l14 14M19 5 5 19",
};
function Icon({ name }: { name: keyof typeof icons }) {
  return (
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.45"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={icons[name]} />
    </svg>
  );
}
export function Navigation({
  preview,
  home,
}: {
  preview: boolean;
  home?: boolean;
}) {
  const { count, open: openBag } = useBag();
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [mode, setMode] = useState<"menu" | "search">("menu");
  const [active, setActive] = useState(false);
  const [term, setTerm] = useState("");
  const matches = looks.filter((l) =>
    (l.name + " " + l.piece + " " + l.color)
      .toLowerCase()
      .includes(term.toLowerCase().trim()),
  );
  function open(next: typeof mode) {
    setActive(true);
    setMode(next);
    setTerm("");
    dialog.current?.showModal();
    if (next === "search")
      requestAnimationFrame(() =>
        dialog.current?.querySelector("input")?.focus(),
      );
  }
  const close = () => dialog.current?.close();
  const links = (
    <>
      <Link
        href={preview ? "/#collection" : "/search?sort=new"}
        onClick={close}
      >
        New In
      </Link>
      <Link
        href={preview ? "/?edit=women#categories" : "/search?q=women"}
        onClick={close}
      >
        Women
      </Link>
      <Link
        href={preview ? "/?edit=men#categories" : "/search?q=men"}
        onClick={close}
      >
        Men
      </Link>
      {home ? (
        <a href="#lookbook" onClick={close}>
          Lookbook
        </a>
      ) : (
        <Link href="/#lookbook" onClick={close}>
          Lookbook
        </Link>
      )}
    </>
  );
  return (
    <>
      <header className="mast">
        <div className="wrap mast-inner">
          <nav aria-label="Collections">
            {!preview && (
              <button
                type="button"
                className="shop-menu"
                aria-haspopup="dialog"
                onClick={() => open("menu")}
              >
                Shop <span aria-hidden="true">+</span>
              </button>
            )}
            {links}
          </nav>
          <button
            className="menu-open"
            aria-label="Open menu"
            onClick={() => open("menu")}
          >
            <Icon name="menu" />
          </button>
          <Link className="wordmark" href="/" aria-label={en.store + " home"}>
            {en.store}
          </Link>
          <div className="utilities">
            <button aria-label="Search" onClick={() => open("search")}>
              <Icon name="search" />
            </button>
            <WishlistLink />
            <Link href="/account" aria-label="Account" prefetch={false}>
              <Icon name="account" />
            </Link>
            <Link
              href="/cart"
              aria-haspopup="dialog"
              onClick={(e) => {
                if (
                  e.ctrlKey ||
                  e.metaKey ||
                  e.altKey ||
                  e.shiftKey ||
                  location.pathname === "/cart"
                )
                  return;
                e.preventDefault();
                openBag();
              }}
              aria-label={count === null ? "Cart" : "Cart (" + count + ")"}
              prefetch={false}
            >
              <Icon name="bag" />
              {count !== null && <span>({count})</span>}
            </Link>
          </div>
        </div>
      </header>
      <dialog
        className="nav-panel"
        onClose={() => {
          setActive(false);
          setMode("menu");
          setTerm("");
        }}
        ref={dialog}
        aria-label={mode === "menu" ? "Menu" : "Search"}
        onClick={(e) => {
          if (e.target === e.currentTarget) close();
        }}
      >
        <div className="wrap">
          <button className="close-menu" aria-label="Close" onClick={close}>
            <Icon name="close" />
          </button>
          {mode === "menu" ? (
            <div className="menu-layout">
              <nav aria-label="Collections menu">
                {links}
                <WishlistLink mobile />
                <Link href="/account" onClick={close}>
                  Account
                </Link>
              </nav>
              {active && !preview && <DiscoveryPanel close={close} />}
            </div>
          ) : (
            <form
              action="/search"
              onKeyDown={(event) => {
                if (event.key !== "ArrowDown" && event.key !== "ArrowUp")
                  return;
                const links = Array.from(
                  event.currentTarget.querySelectorAll<HTMLElement>(
                    "input, .search-picks a",
                  ),
                );
                const index = links.indexOf(event.target as HTMLElement);
                if (index === -1 || links.length < 2) return;
                event.preventDefault();
                links[
                  (links.length +
                    index +
                    (event.key === "ArrowDown" ? 1 : -1)) %
                    links.length
                ].focus();
              }}
              onSubmit={(e) => {
                if (!preview) {
                  e.preventDefault();
                  close();
                  router.push(
                    "/search?" + new URLSearchParams({ q: term.trim() }),
                  );
                  return;
                }
                if (preview) {
                  e.preventDefault();
                  if (matches.length) {
                    close();
                    router.push(
                      window.location.pathname +
                        window.location.search +
                        "#piece-" +
                        matches[0].name,
                    );
                  }
                }
              }}
            >
              <label htmlFor="site-query">
                {preview ? "Search the lookbook" : "Search the collection"}
              </label>
              <div>
                <input
                  id="site-query"
                  type="search"
                  maxLength={100}
                  name="q"
                  value={term}
                  placeholder="What are you looking for?"
                  onChange={(e) => setTerm(e.target.value)}
                />
                <button aria-label="Submit search">
                  <Icon name="search" />
                </button>
              </div>
              {active && !preview && (
                <DiscoveryPanel
                  key={term.trim()}
                  query={term.trim()}
                  close={close}
                />
              )}
              {preview && (
                <div className="suggestions">
                  {matches.map((l) => (
                    <Link
                      key={l.name}
                      href={"/#piece-" + l.name}
                      onClick={close}
                    >
                      {l.piece}
                    </Link>
                  ))}
                  {!matches.length && (
                    <p role="status">
                      No matching looks. Try knitwear or linen.
                    </p>
                  )}
                </div>
              )}
            </form>
          )}
        </div>
      </dialog>
    </>
  );
}
