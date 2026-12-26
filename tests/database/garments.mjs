import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import raw from "./garments.json" with { type: "json" };

export const coupon = z
  .object({
    code: z.string().regex(/^[A-Z0-9][A-Z0-9_-]{2,31}$/),
    amountMinor: z.int().positive(),
    minimumMinor: z.int().positive(),
  })
  .refine((value) => value.amountMinor < value.minimumMinor)
  .parse(raw.coupon);

const quantity = z.int().nonnegative();
const code = z.string().regex(/^[A-Z0-9]+$/);
const color = z.object({
  name: z.string().min(1),
  code: code.optional(),
  image: z.string().regex(/^[a-z0-9-]+$/),
  stock: z.object({ S: quantity, M: quantity, L: quantity, XL: quantity }),
});
const item = z.object({
  code,
  category: z.string().regex(/^[A-Za-z]+$/),
  department: z.enum(["Women", "Men"]),
  slug: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
  title: z.string().min(1),
  priceMinor: z.int().positive(),
  description: z.string().min(1),
  colors: z.array(color).min(1).max(8),
});
const catalog = z.object({
  products: z.array(item).min(1),
  featured: z.array(z.string()).max(4),
});

function variantSku(item, color, size) {
  return ["SLN", item.code, color.code, size].join("-");
}

export function parseGarments(input) {
  const parsed = catalog.parse(input);
  const skus = new Set();
  for (const product of parsed.products) {
    for (const color of product.colors) {
      color.code ??= color.name.toUpperCase();
      if (!code.safeParse(color.code).success)
        throw Error(`Set an uppercase alphanumeric code for ${color.name}`);
      for (const size of Object.keys(color.stock)) {
        const sku = variantSku(product, color, size);
        if (sku.length > 80)
          throw Error("Garment SKU exceeds 80 characters: " + sku);
        if (skus.has(sku)) throw Error("Duplicate garment SKU: " + sku);
        skus.add(sku);
      }
    }
  }
  return parsed;
}

const { products, featured } = parseGarments(raw);
export const slugs = products.map((p) => p.slug);
export const bestSellers = featured.map((code) => {
  const found = products.find((p) => p.code === code);
  if (!found) throw Error("Unknown featured garment " + code);
  return found.slug;
});
export const address = {
  recipient_name: "Sample Guest",
  phone: "0000000",
  address_line: "12 Example Lane",
  city: "Lahore",
  region: "Punjab",
  email: "",
  notes: "",
};

async function seedColor(db, images, product, item, color) {
  const path = /^piece[0-3]$/.test(color.image)
    ? "../../public/solen/"
    : "./garments/";
  const photo = await readFile(
    new URL(path + color.image + ".webp", import.meta.url),
  );
  for (const [size, units] of Object.entries(color.stock)) {
    const variant = randomUUID();
    const key = variant.replaceAll("-", "");
    const sku = variantSku(item, color, size);
    await db.query(
      "insert into public.product_variants(id,product_id,sku,options,price_minor,active) values($1,$2,$3,$4,$5,true)",
      [
        variant,
        product,
        sku,
        JSON.stringify({ Color: color.name, Size: size }),
        item.priceMinor,
      ],
    );
    await db.query(
      "insert into public.product_media(product_id,variant_id,storage_key,alt_text,sort_order) values($1,$2,$3,$4,0)",
      [product, variant, key, color.name + " " + item.title],
    );
    if (units > 0)
      await db.query(
        "insert into public.stock_ledger(variant_id,movement,on_hand_delta,reason,reference_id) values($1,'receipt',$2,'Preview only',$3)",
        [variant, units, randomUUID()],
      );
    images.set(key, photo);
    if (size === "M" && color === item.colors[0])
      await db.query(
        "update public.products set primary_variant_id=$1 where id=$2",
        [variant, product],
      );
  }
}

// Synthetic body measurements and outfit groupings for the disposable fixture.
function sampleDetails(product) {
  const outfits = [
    ["TR", "RK", "WT"],
    ["DJ", "MD"],
    ["VC", "WV", "WT"],
    ["PH", "DJ", "WT"],
    ["LS", "SB", "PC"],
    ["CT", "BJ", "PC"],
    ["KP", "PC"],
    ["OS", "CT", "PC"],
    ["HZ", "PC"],
  ];
  const group = outfits.find((codes) => codes.includes(product.code)) ?? [];
  const pair_with = products
    .filter((p) => p.code !== product.code && group.includes(p.code))
    .map((p) => p.slug);
  const rows = ["S", "M", "L", "XL"].map((size, i) => {
    const start = 80 + i * 6 + (product.department === "Men" ? 6 : 0);
    return {
      size,
      chest: [start, start + 5],
      waist: [start - 14, start - 9],
      hips: [start + 8, start + 13],
    };
  });
  return { size_guide: { sample: true, rows }, pair_with };
}
// The preview runner supplies a fresh in-memory database only.
export async function seedGarments(db) {
  const images = new Map(),
    categories = new Map();
  await db.transaction(async (tx) => {
    for (const [i, p] of products.entries()) {
      if (!categories.has(p.category)) {
        const id = randomUUID();
        await tx.query(
          "insert into public.categories(id,name,slug,published,sort_order) values($1,$2,$3,true,$4)",
          [id, p.category, p.category.toLowerCase(), categories.size],
        );
        categories.set(p.category, id);
      }
      const product = randomUUID();
      await tx.query(
        "insert into public.products(id,category_id,title,slug,short_description,description,brand,seo_title,seo_description,specifications) values($1,$2,$3,$4,$5,$6,'SOLEN',$7,$8,$9)",
        [
          product,
          categories.get(p.category),
          p.title,
          p.slug,
          p.department + " / " + p.category,
          p.description,
          p.title + " | SOLEN",
          p.description.split(". ")[0] + ".",
          JSON.stringify(sampleDetails(p)),
        ],
      );
      for (const c of p.colors) await seedColor(tx, images, product, p, c);
      await tx.query(
        "update public.products set published_at=now()-($1::int*interval '1 day') where id=$2",
        [products.length - i, product],
      );
    }
  });
  return images;
}
