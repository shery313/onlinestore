import "server-only";
import { z } from "zod";
import { customerClient } from "../../lib/supabase/customer";
import { authSettings } from "../identity/auth-settings";

function publicDb(trace?: string) {
  return customerClient({ getAll: () => [], setAll: () => {} }, trace)?.db;
}
const slug = z
  .string()
  .max(160)
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);
const category = z.object({ slug, name: z.string() });
const card = z.object({
  media: z
    .array(
      z.object({
        key: z.string().regex(/^[0-9a-f]{32}$/),
        alt: z.string().trim().min(1).max(180),
      }),
    )
    .max(12)
    .transform((rows) => {
      const config = authSettings(process.env);
      return config
        ? rows.map((row) => ({
            alt: row.alt,
            src:
              config.url + "/storage/v1/object/public/product-media/" + row.key,
          }))
        : [];
    }),
  slug,
  title: z.string(),
  short_description: z.string(),
  category_name: z.string(),
  price_minor: z.int().nonnegative(),
  in_stock: z.boolean(),
  sku: z.string(),
  options: z.record(z.string(), z.unknown()),
});

const span = z
  .tuple([z.number().positive().max(400), z.number().positive().max(400)])
  .refine(([a, b]) => a <= b);
const sizeChart = z.object({
  sample: z.boolean().optional(),
  rows: z
    .array(
      z.object({
        size: z.string().min(1).max(20),
        chest: span,
        waist: span,
        hips: span,
      }),
    )
    .min(1)
    .max(20)
    .refine((rows) => new Set(rows.map((r) => r.size)).size === rows.length),
});
export type SizeChart = z.infer<typeof sizeChart>;
const variant = card.extend({
  size_guide: sizeChart.nullish().catch(null),
  pair_with: z.array(slug).max(4).nullish().catch(null),
  description: z.string(),
  is_primary: z.boolean(),
  category: slug.optional(),
  brand: z.string().nullish(),
  seo_title: z.string().nullish(),
  seo_description: z.string().nullish(),
});
const fields =
  "slug,title,short_description,category_name,price_minor,in_stock,sku,options,media";
const price = z
  .string()
  .regex(/^(?:\d{1,14}(?:\.\d{1,2})?)?$/)
  .default("");
function paisa(text: string) {
  const [whole, fraction = ""] = text.split(".");
  return Number(whole + fraction.padEnd(2, "0"));
}
const filters = z.object({
  q: z.string().trim().max(100).default(""),
  option: z.string().trim().max(60).default(""),
  stock: z.literal("1").optional(),
  min: price,
  max: price,
  category: slug.max(120).optional(),
  sort: z.enum(["relevant", "new", "low", "high"]).default("relevant"),
  page: z
    .string()
    .regex(/^[1-9]\d{0,4}$/)
    .default("1"),
});
export type Query = Record<string, string | string[] | undefined>;
export async function catalog(input: Query, trace?: string) {
  const parsed = filters.safeParse({
    ...input,
    category: input.category || undefined,
  });
  if (!parsed.success) return "invalid";
  const {
    min,
    max,
    q,
    option,
    stock,
    category: chosen,
    sort,
    page,
  } = parsed.data;
  const minimum = paisa(min),
    maximum = max ? paisa(max) : Number.MAX_SAFE_INTEGER;
  if (
    !Number.isSafeInteger(maximum) ||
    minimum > maximum ||
    [q, option].some((s) => /[\p{Cc}]/u.test(s))
  )
    return "invalid";
  const db = publicDb(trace);
  if (!db) return "unconfigured";
  const [groups, result] = await Promise.all([
    db
      .from("categories")
      .select("name,slug")
      .order("sort_order")
      .order("slug")
      .limit(101),
    db
      .rpc("search_catalog", {
        term: q,
        group_slug: chosen ?? "",
        minimum,
        maximum,
        available_only: stock === "1",
        attribute_value: option,
        ordering: sort,
        page_number: Number(page),
      })
      .select(fields),
  ]);
  const categories = category.array().max(100).safeParse(groups.data);
  const cards = card.array().max(13).safeParse(result.data);
  if (groups.error || result.error || !categories.success || !cards.success)
    return "failed";
  return {
    categories: categories.data,
    filters: parsed.data,
    chosen,
    sort,
    page: Number(page),
    more: cards.data.length > 12,
    items: cards.data.slice(0, 12),
  };
}
export async function product({ slug: input, sku }: Query) {
  if (
    !slug.safeParse(input).success ||
    typeof input !== "string" ||
    (sku !== undefined && (typeof sku !== "string" || sku.length > 80))
  )
    return null;
  const db = publicDb();
  if (!db) return "failed";
  const result = await db
    .from("storefront_variants")
    .select(
      fields +
        ",description,is_primary,category,brand,seo_title,seo_description,size_guide,pair_with",
    )
    .eq("slug", input)
    .order("sku")
    .limit(101);
  const rows = variant.array().max(100).safeParse(result.data);
  if (result.error || !rows.success) return "failed";
  const selected = rows.data.find((v) =>
    sku === undefined ? v.is_primary : v.sku === sku,
  );
  return selected && rows.data.every((row) => row.slug === input)
    ? { selected, variants: rows.data }
    : null;
}

// Only the cart page loads these. Prices and stock still come from the cart RPC.
export async function variantPhotos(
  items: { sku: string | null; slug: string | null }[],
) {
  const photos = new Map<string, z.infer<typeof card>["media"][number]>();
  const skus = [
    ...new Set(
      items.flatMap(({ sku, slug }) =>
        slug && sku && /^[A-Za-z0-9][A-Za-z0-9._/-]{0,79}$/.test(sku)
          ? [sku]
          : [],
      ),
    ),
  ];
  if (!skus.length || skus.length > 30) return photos;
  const db = publicDb();
  if (!db) return photos;
  const { data, error } = await db
    .from("storefront_variants")
    .select("slug,sku,media")
    .in("sku", skus)
    .limit(skus.length)
    .abortSignal(AbortSignal.timeout(1200))
    .retry(false);
  if (error || !Array.isArray(data)) return photos;
  const image = card.pick({ slug: true, sku: true, media: true });
  for (const record of data) {
    const row = image.safeParse(record);
    if (!row.success) continue;
    const { slug, sku, media } = row.data;
    if (
      media[0] &&
      items.some((item) => item.sku === sku && item.slug === slug)
    )
      photos.set(sku, media[0]);
  }
  return photos;
}

// Store-curated order only. Unpublished products are excluded by the anonymous view.
export async function bestSellers() {
  const raw = process.env.STOREFRONT_BEST_SELLERS?.trim();
  if (!raw) return [];
  const configured = z
    .array(slug)
    .min(1)
    .max(4)
    .safeParse(raw.split(",").map((value) => value.trim()));
  if (!configured.success) return [];
  const ordered = [...new Set(configured.data)];
  return primaryCards(ordered);
}
export async function primaryCards(ordered: string[]) {
  if (!ordered.length || ordered.length > 4) return [];
  const db = publicDb();
  if (!db) return [];
  const { data, error } = await db
    .from("storefront_variants")
    .select(fields)
    .eq("is_primary", true)
    .in("slug", ordered)
    .limit(4)
    .abortSignal(AbortSignal.timeout(1800))
    .retry(false);
  const rows = card.array().max(4).safeParse(data);
  if (error || !rows.success) return [];
  return ordered.flatMap((key) =>
    rows.data.filter((item) => item.slug === key).slice(0, 1),
  );
}

export async function savedCards(input: unknown) {
  const keys = z
    .array(z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._/-]{0,79}$/))
    .min(1)
    .max(30)
    .safeParse(input);
  const db = publicDb();
  if (!db || !keys.success) return null;
  const { data, error } = await db
    .from("storefront_variants")
    .select(fields)
    .in("sku", keys.data)
    .limit(keys.data.length)
    .abortSignal(AbortSignal.timeout(2500))
    .retry(false);
  const parsed = card.array().max(30).safeParse(data);
  if (error || !parsed.success) return null;
  return keys.data.map(
    (sku) => parsed.data.find((item) => item.sku === sku) ?? null,
  );
}

export async function discover(input: unknown) {
  const q = z
    .string()
    .trim()
    .min(2)
    .max(60)
    .regex(/^[^\p{Cc}]+$/u)
    .safeParse(input);
  if (input !== null && !q.success) return "invalid";
  if (!q.success) {
    const menu = await catalog({ sort: "new" });
    if (typeof menu === "string") return "failed";
    return {
      categories: menu.categories.slice(0, 12),
      items: menu.items.slice(0, 4),
    };
  }
  const db = publicDb();
  if (!db) return "failed";
  const { data, error } = await db
    .rpc("suggest_catalog", { term: q.data })
    .select(fields)
    .abortSignal(AbortSignal.timeout(1800))
    .retry(false);
  const rows = card.array().max(5).safeParse(data);
  if (error || !rows.success) return "failed";
  return { categories: [], items: rows.data };
}

// Retain the exact search and its filters. Only suggest alternatives for a plain first-page miss.
export async function searchResults(query: Query) {
  const result = await catalog(query).catch(() => "failed" as const);
  if (
    typeof result !== "string" &&
    !result.items.length &&
    result.page === 1 &&
    result.sort === "relevant"
  ) {
    const { q, category, min, max, stock, option } = result.filters;
    if (
      q.length >= 2 &&
      q.length <= 60 &&
      !category &&
      !min &&
      !max &&
      !stock &&
      !option
    ) {
      const suggested = await discover(q).catch(() => "failed" as const);
      if (typeof suggested !== "string" && suggested.items.length)
        return {
          result: { ...result, items: suggested.items },
          suggested: true,
        };
    }
  }
  return { result, suggested: false } as const;
}
