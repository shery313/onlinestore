import "server-only";
import { z } from "zod";
import { headers } from "next/headers";
import { requestSession } from "@/lib/supabase/request";
import { hasStaffPermission } from "@/modules/identity/staff";
import { uploadImage } from "./images";

const id = z.uuid();
const instant = z.iso.datetime({ offset: true });
const slug = z
  .string()
  .trim()
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)
  .max(160);
const text = (n: number) => z.string().trim().min(1).max(n);
const category = z.object({
  id,
  name: text(120),
  slug,
  parent_id: id.nullable(),
  published: z.boolean(),
  updated_at: instant,
});
const basic = z.object({
  id,
  slug,
  title: text(200),
  published_at: instant.nullable(),
  updated_at: instant,
});
const variant = z.object({
  id,
  sku: text(80),
  price_minor: z.int().nonnegative(),
  options: z.record(z.string(), z.string()),
  active: z.boolean(),
  weight_grams: z.int().positive().nullable(),
});
const product = basic.extend({
  category_id: id,
  short_description: z.string(),
  description: z.string(),
  brand: z.string().nullable(),
  seo_title: z.string().nullable(),
  seo_description: z.string().nullable(),
  variants: variant.array().max(100),
  media: z
    .array(
      z.object({
        id,
        storage_key: z.string().regex(/^[a-f0-9]{32}$/),
        alt_text: text(180),
        sort_order: z.int().min(0).max(5),
        variant_id: id.nullable(),
      }),
    )
    .max(606),
});
export type Product = z.infer<typeof product>;
export type Category = z.infer<typeof category>;
async function access(mode: "read" | "write") {
  const session = await requestSession(mode, "staff");
  if (
    !session ||
    (mode === "write" &&
      (await headers()).get("origin") !== session.appOrigin) ||
    !(await hasStaffPermission(session.db, "admin.access")) ||
    !(await hasStaffPermission(session.db, "catalog.manage"))
  )
    return null;
  return session.db;
}
export async function readCatalog(
  query: Record<string, string | string[] | undefined>,
) {
  const db = await access("read");
  if (!db) return null;
  const input = z
    .object({
      item: id.optional(),
      page: z
        .string()
        .regex(/^[1-9]\d{0,4}$/)
        .default("1"),
    })
    .safeParse(query);
  if (!input.success) return "failed";
  const { item, page } = input.data;
  const { data, error } = await db.rpc("staff_catalog", {
    item: item ?? null,
    page_no: Number(page),
  });
  const parsed = z
    .object({
      categories: category.array().max(100),
      rows: basic.array().max(21).optional(),
      product: product.optional(),
    })
    .safeParse(data);
  if (
    error ||
    !parsed.success ||
    (item ? parsed.data.product?.id !== item : !parsed.data.rows)
  )
    return "failed";
  return { ...parsed.data, page: Number(page) };
}
const maybe = id.or(z.literal("")).transform((v) => v || null);
const context = z
  .object({
    item: maybe,
    revision: instant.or(z.literal("")).transform((v) => v || null),
  })
  .refine((v) => !!v.item === !!v.revision);
const price = z
  .string()
  .regex(/^\d{1,14}(?:\.\d{1,2})?$/)
  .transform((v) => {
    const [whole, fraction = ""] = v.split(".");
    return Number(whole + fraction.padEnd(2, "0"));
  })
  .pipe(z.int().nonnegative());
const options = z
  .string()
  .max(1000)
  .transform((value, ctx) => {
    const pairs = new Map<string, string>();
    for (const line of value.split(/\r?\n/)) {
      if (!line.trim()) continue;
      const split = line.indexOf("="),
        k = line.slice(0, split).trim(),
        v = line.slice(split + 1).trim();
      if (
        split < 1 ||
        !k ||
        !v ||
        k.length > 60 ||
        v.length > 60 ||
        pairs.has(k) ||
        ["__proto__", "constructor", "prototype"].includes(k)
      ) {
        ctx.addIssue({
          code: "custom",
          message: "Use one unique name=value per line.",
        });
        return z.NEVER;
      }
      pairs.set(k, v);
    }
    return Object.fromEntries(pairs);
  });
const position = z
  .string()
  .regex(/^[0-5]$/)
  .transform(Number);
const payload = z.discriminatedUnion("operation", [
  z.object({
    operation: z.literal("category"),
    label: text(120),
    handle: slug.max(120),
    parent: maybe,
    state: z.enum(["live", "draft", "archive"]),
  }),
  z.object({
    operation: z.literal("details"),
    category: id,
    title: text(200),
    slug,
    summary: z.string().trim().max(500),
    description: z.string().trim().max(30000),
    brand: z.string().trim().max(120),
    seo_title: z.string().trim().max(200),
    seo_description: z.string().trim().max(500),
  }),
  z.object({
    operation: z.literal("variant"),
    id: maybe,
    sku: text(80).regex(/^[A-Za-z0-9][A-Za-z0-9._/-]*$/),
    options,
    price,
    active: z.enum(["yes", "no"]).transform((v) => v === "yes"),
    weight: z
      .string()
      .regex(/^(?:[1-9]\d{0,9})?$/)
      .transform((v) => (v ? Number(v) : null))
      .pipe(z.int().positive().max(2147483647).nullable()),
  }),
  z.object({
    operation: z.literal("image"),
    variant: maybe,
    alt: text(180),
    position,
  }),
  z.object({ operation: z.literal("caption"), id, alt: text(180) }),
  z.object({
    operation: z.enum(["archive_image", "archive_variant"]),
    id,
    confirm: z.literal("yes"),
  }),
  z.object({ operation: z.literal("publish"), variant: id }),
  z.object({ operation: z.literal("archive"), confirm: z.literal("yes") }),
  z.object({ operation: z.literal("draft") }),
]);
const status = z.enum([
  "ok",
  "invalid",
  "stale",
  "linked",
  "duplicate",
  "incomplete",
  "media",
  "draft",
  "stock",
]);
export async function saveCatalog(form: FormData) {
  const db = await access("write");
  if (!db) return null;
  const raw = Object.fromEntries(form);
  const ctx = context.safeParse(raw),
    parsed = payload.safeParse(raw);
  const item =
    raw.operation === "category" ? null : (id.safeParse(raw.item).data ?? null);
  if (!ctx.success || !parsed.success) return { result: "invalid", item };
  const { operation, ...fields } = parsed.data;
  if (operation === "category") {
    const { data, error } = await db.rpc("save_category", {
      ...ctx.data,
      ...fields,
    });
    return {
      item: null,
      result: error ? "failed" : (status.safeParse(data).data ?? "failed"),
    };
  }
  if (!item && operation !== "details") return { item, result: "invalid" };
  if (operation === "image") {
    const file = form.get("photo");
    if (!(file instanceof File)) return { item, result: "file" };
    const current = await db.rpc("staff_catalog", { item, page_no: 1 });
    const draft = product.safeParse(current.data?.product);
    if (
      current.error ||
      !draft.success ||
      draft.data.updated_at !== ctx.data.revision ||
      draft.data.published_at
    )
      return { item, result: "stale" };
    const image = parsed.data;
    if (
      image.operation !== "image" ||
      (image.variant &&
        !draft.data.variants.some((v) => v.id === image.variant))
    )
      return { item, result: "invalid" };
    if (
      draft.data.media.some(
        (m) =>
          m.variant_id === image.variant && m.sort_order === image.position,
      )
    )
      return { item, result: "duplicate" };
    const uploaded = await uploadImage(file);
    if (uploaded.error) return { item, result: uploaded.error };
    Object.assign(fields, { key: uploaded.key });
  }
  const { data, error } = await db.rpc("edit_product", {
    ...ctx.data,
    operation,
    fields,
  });
  const response = z
    .object({ item: id.optional(), result: status })
    .safeParse(data);
  if (error || !response.success) return { item, result: "failed" };
  return {
    item:
      operation === "archive" && response.data.result === "ok"
        ? null
        : (response.data.item ?? item),
    result: response.data.result,
  };
}
