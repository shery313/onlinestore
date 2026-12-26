import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { createFixture } from "./fixture.mjs";
import { bestSellers, parseGarments, seedGarments } from "./garments.mjs";
import catalog from "./garments.json" with { type: "json" };

function sampleCatalog() {
  const item = catalog.products[0];
  const { stock, image } = item.colors[0];
  const colors = [{ name: "Sky Blue", stock, image }];
  return { products: [{ ...item, code: "TEST", colors }], featured: [] };
}

test("a stable color code allows multi-word display names", () => {
  const sample = sampleCatalog();
  const color = sample.products[0].colors[0];
  assert.throws(() => parseGarments(sample), /alphanumeric code for Sky Blue/);
  color.code = "SKY";
  const parsed = parseGarments(sample).products[0].colors[0];
  assert.equal(parsed.name, "Sky Blue");
  assert.equal(parsed.code, "SKY");
});

test("invalid, duplicate and oversized garment SKUs fail before seeding", () => {
  const sample = sampleCatalog();
  const product = sample.products[0];
  const color = product.colors[0];
  color.code = "BAD CODE";
  assert.throws(() => parseGarments(sample), /code/);
  color.code = "SKY";
  product.colors.push({ ...color, name: "Cloud Blue" });
  assert.throws(() => parseGarments(sample), /Duplicate garment SKU/);
  product.colors.pop();
  // The single-letter sizes fit exactly, but XL would exceed the DB limit.
  color.code = "X".repeat(80 - "SLN-TEST--S".length);
  assert.throws(() => parseGarments(sample), /exceeds 80 characters/);
});

test("disposable catalog publishes the configured SKUs with the right photos, prices and stock", async () => {
  const db = await createFixture();
  try {
    const images = await seedGarments(db);
    const expected = new Map();
    for (const item of catalog.products) {
      for (const color of item.colors) {
        const directory = ["piece0", "piece1", "piece2", "piece3"].includes(
          color.image,
        )
          ? "../../public/solen/"
          : "./garments/";
        const photo = await readFile(
          new URL(directory + color.image + ".webp", import.meta.url),
        );
        assert.equal(photo.toString("ascii", 8, 12), "WEBP");
        for (const [size, stock] of Object.entries(color.stock)) {
          const sku = [
            "SLN",
            item.code,
            color.code ?? color.name.toUpperCase(),
            size,
          ].join("-");
          expected.set(sku, {
            photo,
            slug: item.slug,
            color: color.name,
            size,
            stock,
            price: item.priceMinor,
            primary: color === item.colors[0] && size === "M",
            alt: color.name + " " + item.title,
          });
        }
      }
    }
    const balances = await db.query(
      "select sku,available_qty from public.stock_balances join public.product_variants v on variant_id=v.id",
    );
    assert.equal(balances.rows.length, expected.size);
    for (const b of balances.rows)
      assert.equal(b.available_qty, expected.get(b.sku).stock);
    await db.exec("set role anon");
    const { rows } = await db.query("select * from public.storefront_variants");
    assert.equal(rows.length, expected.size);
    const primary = new Set();
    for (const row of rows) {
      const item = expected.get(row.sku);
      assert.equal(row.slug, item.slug);
      assert.equal(row.size_guide.sample, true);
      assert.ok(row.size_guide.rows.some((entry) => entry.size === item.size));
      assert.ok(row.pair_with.length > 0);
      assert.ok(!row.pair_with.includes(row.slug));
      assert.ok(
        row.pair_with.every((slug) =>
          catalog.products.some((p) => p.slug === slug),
        ),
      );
      assert.equal(row.price_minor, item.price);
      assert.equal(row.in_stock, item.stock > 0);
      assert.deepEqual(row.options, { Size: item.size, Color: item.color });
      assert.equal(row.media[0].alt, item.alt);
      assert.ok(
        item.photo.equals(images.get(row.media[0].key)),
        "Wrong photo for " + row.sku,
      );
      assert.equal(row.is_primary, item.primary);
      if (row.is_primary) primary.add(row.slug);
      expected.delete(row.sku);
    }
    assert.equal(expected.size, 0);
    assert.equal(primary.size, catalog.products.length);
    for (const slug of bestSellers) assert.ok(primary.has(slug));
  } finally {
    await db.close();
  }
});
