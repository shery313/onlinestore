import { ProductReviews } from "@/components/storefront/product-reviews";
import { Suspense } from "react";
import { Pairings } from "@/components/storefront/pairings";
import { MobileBuy } from "@/components/storefront/shopping-bag";
import { SaveItem, Recent } from "@/components/storefront/saved-items";
import { optionLabel } from "@/components/storefront/option-label";
import Link from "next/link";
import { AddForm } from "@/components/storefront/shopping-bag";
import { Submit } from "@/components/ui/submit";
import { Gallery } from "@/components/storefront/gallery";
import { ProductQuantity } from "@/components/storefront/product-quantity";
import { CouponOffer } from "@/components/storefront/coupon-offer";
import { notFound } from "next/navigation";
import { Header } from "@/components/storefront/header";
import { VariantPicker } from "@/components/storefront/variant-picker";
import { headers } from "next/headers";
import {
  productPage,
  productMetadata,
  productSchema,
} from "@/modules/catalog/seo";
import { en } from "@/lib/en";
import { formatPKR } from "@/lib/money";
import "../product.css";
export const dynamic = "force-dynamic";
type Props = PageProps<"/products/[slug]">;
async function load({ params, searchParams }: Props) {
  const { slug } = await params;
  const { sku } = await searchParams;
  return Array.isArray(sku) ? null : productPage(slug, sku);
}
export async function generateMetadata(props: Props) {
  const data = await load(props);
  return data && data !== "failed" ? productMetadata(data.selected) : {};
}
export default async function Product(props: Props) {
  const data = await load(props);
  if (!data) notFound();
  if (data === "failed")
    return (
      <main className="frame" id="main" tabIndex={-1}>
        <p role="alert">{en.catalogError}</p>
        <Link href="/">{en.resetCatalog}</Link>
      </main>
    );
  const { reviews } = await props.searchParams;
  const reviewPage =
    typeof reviews === "string" && /^[1-9]\d{0,3}$/.test(reviews)
      ? Number(reviews)
      : 1;
  const { selected, variants } = data;
  const schema = productSchema(selected);
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  const returns = process.env.STOREFRONT_RETURN_INFORMATION?.trim();
  return (
    <div className="frame">
      <Header>
        <main id="main" tabIndex={-1} className="product-detail">
          {schema && (
            <script
              type="application/ld+json"
              nonce={nonce}
              dangerouslySetInnerHTML={{ __html: schema }}
            />
          )}
          <nav className="product-path" aria-label="Breadcrumb">
            <Link href="/">Home</Link>
            <Link href="/search">{en.title}</Link>
            {selected.category ? (
              <Link href={"/category/" + selected.category}>
                {selected.category_name}
              </Link>
            ) : (
              <span>{selected.category_name}</span>
            )}
          </nav>
          <div className="product-layout">
            <div className="product-media">
              {selected.media.length ? (
                <Gallery key={selected.sku} photos={selected.media} />
              ) : (
                <p className="display aspect-square content-center">
                  {en.imageUnavailable}
                </p>
              )}
            </div>
            <div className="product-info">
              <h1>{selected.title}</h1>
              <div
                className="product-price"
                aria-live="polite"
                aria-atomic="true"
              >
                <p>{formatPKR(selected.price_minor)}</p>
                <p className="product-stock" data-available={selected.in_stock}>
                  {selected.in_stock ? en.inStock : en.outOfStock}
                </p>
              </div>
              <section aria-labelledby="product-options">
                <h2 className="sr-only" id="product-options">
                  {en.options}
                </h2>
                <VariantPicker selected={selected} variants={variants} />
              </section>
              {selected.in_stock ? (
                <AddForm
                  key={selected.sku}
                  className="product-purchase"
                  id="buy-product"
                >
                  <input type="hidden" name="operation" value="add" />
                  <input
                    type="hidden"
                    name="product_slug"
                    value={selected.slug}
                  />
                  <input type="hidden" name="item_sku" value={selected.sku} />
                  <ProductQuantity />
                  <Submit label={en.addCart} />
                </AddForm>
              ) : (
                <p className="product-sold">
                  {variants.some((v) => v.in_stock)
                    ? "This option is sold out. Choose another available option."
                    : "All options are sold out."}
                </p>
              )}
              <SaveItem detail sku={selected.sku} title={selected.title} />
              {selected.in_stock && (
                <>
                  <CouponOffer />
                  <MobileBuy
                    key={selected.sku}
                    price={selected.price_minor}
                    variant={optionLabel(selected)}
                  />
                </>
              )}
              <div className="product-notes">
                <details open>
                  <summary>Product details</summary>
                  <p>{selected.description}</p>
                  <p className="product-sku">
                    {en.sku} · {selected.sku}
                  </p>
                </details>
                <details>
                  <summary>{en.payment}</summary>
                  <p>
                    {en.intro} Enter your city and region at checkout to check
                    delivery availability and review shipping costs before
                    ordering.
                  </p>
                </details>
                {returns && (
                  <details>
                    <summary>Returns</summary>
                    <p>{returns}</p>
                  </details>
                )}
              </div>
            </div>
          </div>
          <Suspense fallback={null}>
            <Pairings slug={selected.slug} links={selected.pair_with ?? []} />
          </Suspense>
          <Suspense fallback={<p role="status">Loading reviews&hellip;</p>}>
            <ProductReviews
              key={selected.slug}
              slug={selected.slug}
              sku={selected.sku}
              page={reviewPage}
            />
          </Suspense>
          <Recent sku={selected.sku} />
        </main>
      </Header>
      <footer>{en.currency}</footer>
    </div>
  );
}
