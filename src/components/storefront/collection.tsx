import Link from "next/link";
import { CardPhoto } from "./card-photo";
import { SaveItem } from "./saved-items";
import { en } from "@/lib/en";
import { formatPKR } from "@/lib/money";
import type { catalog } from "@/modules/catalog/read";

import { optionLabel } from "./option-label";
export { optionLabel };
export function Collection({
  result,
}: {
  result: Awaited<ReturnType<typeof catalog>>;
}) {
  if (typeof result === "string")
    return (
      <div className="display">
        {result === "failed" && <p role="alert">{en.catalogError}</p>}
        {result === "invalid" && <p role="alert">{en.badFilters}</p>}
        <Link href="/search">{en.resetCatalog}</Link>
      </div>
    );
  const { categories, chosen, sort, page, items, more, filters } = result;
  const filtered = Boolean(
    chosen ||
    filters.q ||
    filters.option ||
    filters.min ||
    filters.max ||
    filters.stock ||
    page > 1,
  );
  const pageUrl = (n: number) => ({
    pathname: "/search",
    query: { ...filters, page: n },
    hash: "collection",
  });
  return (
    <>
      <form
        action="/search"
        className="browse"
        role="search"
        key={JSON.stringify(filters)}
      >
        <label className="search-term">
          {en.searchProducts}
          <input
            type="search"
            name="q"
            maxLength={100}
            defaultValue={filters.q}
          />
        </label>
        <label>
          {en.collection}
          <select name="category" defaultValue={chosen ?? ""}>
            <option value="">{en.allCategories}</option>
            {categories.map((c) => (
              <option key={c.slug} value={c.slug}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          {en.sortBy}
          <select name="sort" defaultValue={sort}>
            <option value="relevant">{en.relevant}</option>
            <option value="new">{en.newest}</option>
            <option value="low">{en.lowPrice}</option>
            <option value="high">{en.highPrice}</option>
          </select>
        </label>
        <label>
          {en.minimumPrice}
          <input
            name="min"
            inputMode="decimal"
            pattern="[0-9]{1,14}([.][0-9]{1,2})?"
            defaultValue={filters.min}
          />
        </label>
        <label>
          {en.maximumPrice}
          <input
            name="max"
            inputMode="decimal"
            pattern="[0-9]{1,14}([.][0-9]{1,2})?"
            defaultValue={filters.max}
          />
        </label>
        <label>
          {en.optionFilter}
          <input name="option" maxLength={60} defaultValue={filters.option} />
        </label>
        <label className="stock-filter">
          <input
            type="checkbox"
            name="stock"
            value="1"
            defaultChecked={Boolean(filters.stock)}
          />
          {en.stockOnly}
        </label>
        <button type="submit">{en.applyFilters}</button>
        {filtered && <Link href="/search">{en.resetCatalog}</Link>}
      </form>
      {items.length ? (
        <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((row) => (
            <li key={row.slug} className="catalog-item">
              <SaveItem sku={row.sku} title={row.title} />
              {row.media[0] && (
                <Link
                  className="mb-4 block w-full"
                  href={{
                    pathname: "/products/" + row.slug,
                    query: { sku: row.sku },
                  }}
                  prefetch={false}
                  aria-label={row.title}
                >
                  <CardPhoto slug={row.slug} photos={row.media} />
                </Link>
              )}
              <p className="text-sm text-[var(--accent)]">
                {row.category_name}
              </p>
              <h2>
                <Link
                  prefetch={false}
                  href={{
                    pathname: "/products/" + row.slug,
                    query: { sku: row.sku },
                  }}
                >
                  {row.title}
                </Link>
              </h2>
              <p>{row.short_description}</p>
              <p className="mt-5 text-sm">{optionLabel(row)}</p>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <b>{formatPKR(row.price_minor)}</b>
                <span>{row.in_stock ? en.inStock : en.outOfStock}</span>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <div className="display">
          <h2>{filtered ? en.noResults : en.empty}</h2>
          {filtered ? (
            <Link href="/search">{en.resetCatalog}</Link>
          ) : (
            <p>{en.description}</p>
          )}
        </div>
      )}
      <nav className="flex gap-6">
        {page > 1 && <Link href={pageUrl(page - 1)}>{en.previous}</Link>}
        {more && <Link href={pageUrl(page + 1)}>{en.next}</Link>}
      </nav>
    </>
  );
}
