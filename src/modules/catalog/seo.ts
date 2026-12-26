import "server-only";
import { cache } from "react";
import type { Metadata } from "next";
import { authSettings } from "../identity/auth-settings";
import { catalog, product } from "./read";
import { en } from "@/lib/en";

type Item = Exclude<
  Awaited<ReturnType<typeof product>>,
  string | null
>["selected"];
function origin() {
  return authSettings(process.env)?.appOrigin;
}
export function indexOrigin() {
  const base = origin();
  return process.env.STOREFRONT_INDEXING === "enabled" &&
    base?.startsWith("https://") &&
    !["localhost", "127.0.0.1", "[::1]"].includes(new URL(base).hostname)
    ? base
    : null;
}
export const productPage = cache((slug: string, sku?: string) =>
  product({ slug, sku }),
);
export const categoryPage = cache(async (slug: string) => {
  const result = await catalog({ category: slug });
  if (typeof result === "string")
    return result === "invalid" ? null : ("failed" as const);
  const category = result.categories.find((c) => c.slug === slug);
  return category ? { category, result } : null;
});
function metadata(
  path: string,
  title: string,
  description: string,
  image?: Item["media"][number],
): Metadata {
  const base = origin();
  if (!base) return { title };
  const url = base + path;
  return {
    title,
    description,
    alternates: { canonical: url },
    robots: { index: !!indexOrigin(), follow: !!indexOrigin() },
    openGraph: {
      type: "website",
      title,
      description,
      url,
      ...(image
        ? { images: [{ url: image.src + "/1600.webp", alt: image.alt }] }
        : {}),
    },
  };
}
export function homeMetadata() {
  return metadata("/", en.store, en.title + ". " + en.intro);
}
export function categoryMetadata(
  data: Exclude<Awaited<ReturnType<typeof categoryPage>>, string | null>,
) {
  const name = data.category.name;
  return metadata(
    "/category/" + data.category.slug,
    name,
    "Browse " + name + ". " + en.intro,
    data.result.items[0]?.media[0],
  );
}
export function productMetadata(item: Item) {
  return metadata(
    "/products/" + item.slug,
    item.seo_title?.trim() || item.title,
    item.seo_description?.trim() || item.short_description,
    item.media[0],
  );
}
export function productSchema(item: Item) {
  const base = origin();
  if (!base) return null;
  const url = new URL("/products/" + item.slug, base);
  if (!item.is_primary) url.searchParams.set("sku", item.sku);
  const amount = BigInt(item.price_minor);
  const price =
    String(amount / 100n) + "." + String(amount % 100n).padStart(2, "0");
  return JSON.stringify({
    "@context": "https://schema.org",
    "@type": "Product",
    name: item.title,
    description: item.short_description,
    sku: item.sku,
    category: item.category_name,
    url: url.href,
    ...(item.brand ? { brand: { "@type": "Brand", name: item.brand } } : {}),
    ...(item.media.length
      ? { image: item.media.map((photo) => photo.src + "/1600.webp") }
      : {}),
    offers: {
      "@type": "Offer",
      priceCurrency: "PKR",
      price,
      url: url.href,
      availability:
        "https://schema.org/" + (item.in_stock ? "InStock" : "OutOfStock"),
    },
  })
    .replaceAll("<", "\\u003c")
    .replaceAll(">", "\\u003e")
    .replaceAll("&", "\\u0026");
}
