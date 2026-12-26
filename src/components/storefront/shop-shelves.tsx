import { SaveItem } from "./saved-items";
import { CardPhoto } from "./card-photo";
import Image from "next/image";
import Link from "next/link";
import { AddForm } from "@/components/storefront/shopping-bag";
import type { catalog } from "@/modules/catalog/read";
import { formatPKR } from "@/lib/money";
import { Submit } from "@/components/ui/submit";
import { Photo } from "./gallery";
import { looks } from "./campaign";
import { optionLabel } from "./collection";
import { QuickView } from "./quick-view";
import { swatch } from "./swatch";
type Inventory = Exclude<Awaited<ReturnType<typeof catalog>>, string>;

export function ShopShelves({
  data,
  featured,
}: {
  data: Inventory;
  featured: Inventory["items"];
}) {
  const newItems = data.items
    .filter((row) => !featured.some((f) => f.slug === row.slug))
    .slice(0, 4);
  return (
    <>
      {!!data.categories.length && (
        <section className="wrap shelf" id="categories">
          <div className="shelf-title">
            <h2>Shop by Category</h2>
            <Link href="/search">View all</Link>
          </div>
          <div className="tile-grid">
            {data.categories.slice(0, 4).map((c) => {
              const i = looks.findIndex((l) => l.name.toLowerCase() === c.slug);
              const image = data.items.find((p) => p.category_name === c.name)
                ?.media[0];
              return (
                <Link
                  key={c.slug}
                  className="category-tile"
                  href={"/category/" + c.slug}
                >
                  <span className="print">
                    {i < 0 && image ? (
                      <Photo photo={image} mode="card" />
                    ) : (
                      <Image
                        unoptimized
                        src={
                          i < 0
                            ? "/solen/linen.webp"
                            : "/solen/look" + i + ".webp"
                        }
                        alt=""
                        width={623}
                        height={623}
                      />
                    )}
                  </span>
                  <span>{c.name}</span>
                </Link>
              );
            })}
          </div>
        </section>
      )}
      {featured.length > 0 && (
        <Rack id="collection" title="Best Sellers" items={featured} />
      )}
      {newItems.length > 0 && (
        <Rack
          id={featured.length ? "new-in" : "collection"}
          title="New In"
          items={newItems}
        />
      )}
    </>
  );
}

function Rack({
  id,
  title,
  items,
}: {
  id: string;
  title: string;
  items: Inventory["items"];
}) {
  return (
    <section className="wrap shelf" id={id}>
      <div className="shelf-title">
        <h2>{title}</h2>
        <Link href="/search?sort=new">Shop all</Link>
      </div>
      <div className="tile-grid">
        {items.map((item) => {
          const href = {
            pathname: "/products/" + item.slug,
            query: { sku: item.sku },
          };
          return (
            <article
              className="arrival"
              key={item.slug}
              aria-label={item.title}
            >
              <Link href={href} prefetch={false}>
                <span className="print">
                  {item.media[0] ? (
                    <CardPhoto slug={item.slug} photos={item.media} />
                  ) : (
                    <span>Image unavailable</span>
                  )}
                </span>
                <span className="piece-title">{item.title}</span>
              </Link>
              <SaveItem sku={item.sku} title={item.title} />
              <QuickView
                slug={item.slug}
                sku={item.sku}
                title={item.title}
                category={item.category_name}
                photo={item.media[0]}
              />
              <p>{formatPKR(item.price_minor)}</p>
              <p className="variant-caption">
                {swatch(item.options)}
                {optionLabel(item)}
              </p>
              {item.in_stock ? (
                <AddForm>
                  <input type="hidden" name="operation" value="add" />
                  <input type="hidden" name="product_slug" value={item.slug} />
                  <input type="hidden" name="item_sku" value={item.sku} />
                  <input type="hidden" name="units" value="1" />
                  <Submit label="Add to bag" />
                </AddForm>
              ) : (
                <p>Out of stock</p>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}
