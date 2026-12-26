import { promotions } from "@/modules/cart-checkout/promotions";
import { Offers } from "@/components/storefront/offers";
import { Recent } from "@/components/storefront/saved-items";
import { CollectionMotion } from "@/components/storefront/collection-motion";
import { CampaignSlider } from "@/components/storefront/campaign-slider";
import Link from "next/link";
import { homeMetadata } from "@/modules/catalog/seo";
import { Header } from "@/components/storefront/header";
import { looks } from "@/components/storefront/campaign";
import { Lookbook } from "@/components/storefront/lookbook";
import { ShopShelves } from "@/components/storefront/shop-shelves";
import { Footer, Story } from "@/components/storefront/story";
import { en } from "@/lib/en";
import { catalog, bestSellers } from "@/modules/catalog/read";
import { Collection } from "@/components/storefront/collection";
export const dynamic = "force-dynamic";
export async function generateMetadata({ searchParams }: PageProps<"/">) {
  return Object.keys(await searchParams).length ? {} : homeMetadata();
}

function lookbookLinks(featured: Awaited<ReturnType<typeof bestSellers>>) {
  return looks.map(({ piece, color }) => {
    const matches = featured.filter(({ title, options }) => {
      if (title.toLowerCase() !== piece.toLowerCase()) return false;
      const shades = Object.entries(options).filter(([key]) =>
        /^colou?r$/i.test(key),
      );
      const shade = shades[0]?.[1];
      return (
        shades.length === 1 &&
        typeof shade === "string" &&
        shade.toLowerCase() === color.toLowerCase()
      );
    });
    if (matches.length !== 1) return null;
    const { slug, sku } = matches[0];
    return `/products/${slug}?sku=${encodeURIComponent(sku)}`;
  });
}

export default async function Home({ searchParams }: PageProps<"/">) {
  const query = await searchParams;
  const filtered = [
    "q",
    "category",
    "option",
    "sort",
    "stock",
    "page",
    "min",
    "max",
  ].some((k) => k in query);
  const [result, featured] = await Promise.all([
    catalog(filtered ? query : { sort: "new" }).catch(() => "failed" as const),
    filtered ? [] : bestSellers().catch(() => []),
  ]);
  if (filtered)
    return (
      <div className="frame">
        <Header>
          <main id="main" tabIndex={-1}>
            <h1>{en.title}</h1>
            <Collection result={result} />
          </main>
        </Header>
      </div>
    );
  const live =
    typeof result !== "string" && result.items.length ? result : null;
  const board = live ? await promotions() : null;
  const edit =
    query.edit === "women" || query.edit === "men" ? query.edit : null;
  return (
    <div className="editorial">
      <Header home preview={!live}>
        <CollectionMotion edit={edit} />
        <main id="main" tabIndex={-1}>
          <CampaignSlider live={!!live} />
          {board && board.offers.length > 0 && <Offers board={board} />}
          {live ? (
            <>
              <ShopShelves data={live} featured={featured} />
              <Lookbook
                edit={null}
                hideCategories={!!live.categories.length}
                productLinks={lookbookLinks(featured)}
              />
            </>
          ) : (
            <div id="collection">
              {result === "failed" && (
                <p className="wrap fault" role="alert">
                  {en.catalogError} <Link href="/">Retry</Link>
                </p>
              )}
              <Lookbook edit={edit} />
            </div>
          )}
          {live && (
            <div className="wrap">
              <Recent />
            </div>
          )}
          <Story />
        </main>
      </Header>
      <Footer preview={!live} />
    </div>
  );
}
