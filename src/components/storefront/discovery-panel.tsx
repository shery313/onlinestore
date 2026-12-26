"use client";
import Link from "next/link";
import { useState, useEffect } from "react";
import type { Discovery } from "@/app/api/discover/route";
import { Photo } from "./gallery";
import { formatPKR } from "@/lib/money";

export function DiscoveryPanel({
  query,
  close,
}: {
  query?: string;
  close: () => void;
}) {
  const [result, setResult] = useState<Discovery | null>();
  const [attempt, retry] = useState(0);
  const menu = query === undefined;
  useEffect(() => {
    if (!menu && (query.length < 2 || query.length > 60)) return;
    const controller = new AbortController();
    const timer = setTimeout(
      async () => {
        try {
          const response = await fetch(
            menu
              ? "/api/discover"
              : "/api/discover?q=" + encodeURIComponent(query),
            {
              signal: AbortSignal.any([
                controller.signal,
                AbortSignal.timeout(4500),
              ]),
            },
          );
          if (!response.ok) throw new Error();
          const data: Discovery = await response.json();
          if (!controller.signal.aborted) setResult(data);
        } catch {
          if (!controller.signal.aborted) setResult(null);
        }
      },
      menu ? 0 : 230,
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, menu, attempt]);
  if (!menu && query.length < 2)
    return (
      <p className="search-help">
        Type at least two characters to see products.
      </p>
    );
  if (!menu && query.length > 60)
    return <p role="status">Press Enter to search the full catalog.</p>;
  if (result === undefined)
    return (
      <p role="status" className="search-help">
        {menu ? "Loading collections" : "Finding pieces"}&hellip;
      </p>
    );
  if (!result)
    return (
      <p role="alert" className="search-help">
        Could not load suggestions.{" "}
        <button
          type="button"
          className="text-link"
          onClick={() => {
            setResult(undefined);
            retry(attempt + 1);
          }}
        >
          Retry
        </button>
      </p>
    );
  return (
    <section
      className={menu ? "menu-discovery" : "search-discovery"}
      aria-label={menu ? "Shop by category" : "Product suggestions"}
    >
      {menu && (
        <div className="menu-groups">
          <p className="caption">Categories</p>
          {result.categories.map((c) => (
            <Link
              prefetch={false}
              key={c.slug}
              onClick={close}
              href={"/category/" + c.slug}
            >
              {c.name}
            </Link>
          ))}
          <Link href="/search" onClick={close}>
            View all products &rarr;
          </Link>
        </div>
      )}
      <div>
        {menu ? (
          <p className="caption">New in</p>
        ) : (
          <p role="status" className="caption">
            {!result.items.length
              ? "No matches. Try a different name."
              : result.items.length === 1
                ? "1 suggestion"
                : result.items.length + " suggestions"}
          </p>
        )}
        <ul className={menu ? "menu-picks" : "search-picks"}>
          {result.items.map((item) => (
            <li key={item.slug}>
              <Link
                onClick={close}
                prefetch={false}
                href={{
                  pathname: "/products/" + item.slug,
                  query: { sku: item.sku },
                }}
              >
                <span>
                  {item.photo && (
                    <Photo mode={menu ? "card" : "thumb"} photo={item.photo} />
                  )}
                </span>
                <span>
                  {item.title}
                  <small>
                    {item.category_name}
                    {!item.in_stock && " / Sold out"}
                  </small>
                </span>
                <span>{formatPKR(item.price_minor)}</span>
              </Link>
            </li>
          ))}
        </ul>
        {!menu && !!result.items.length && (
          <Link
            href={{ pathname: "/search", query: { q: query } }}
            onClick={close}
            className="all-matches"
          >
            Search all products &rarr;
          </Link>
        )}
      </div>
    </section>
  );
}
