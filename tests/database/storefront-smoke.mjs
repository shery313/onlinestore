import assert from "node:assert/strict";

// Read-only checks against the disposable garments preview.
const origin = "http://127.0.0.1:3224";
async function page(path) {
  const result = await fetch(origin + path, { redirect: "error" });
  assert.equal(result.status, 200, path);
  assert.equal(result.headers.get("x-store-fixture"), "garments");
  return (await result.text()).replace(
    /<script\b[^>]*>[\s\S]*?<\/script>/g,
    "",
  );
}
const home = await page("/");
assert.match(home, /aria-label="Shopping bag"/);
assert.match(home, /aria-label="Wishlist"/);
assert.match(home, /class="save-heart"/);
assert.match(home, /class="swap-photo"/);
const detail = await page("/products/belted-trench-coat?sku=SLN-TR-ESPRESSO-L");
assert.match(detail, /id="buy-product"/);
assert.match(detail, /class="save-detail"/);
assert.doesNotMatch(
  await page("/products/brushed-overshirt?sku=SLN-OS-CHARCOAL-XL"),
  /id="buy-product"/,
);
assert.equal((home.match(/href="#lookbook"/g) ?? []).length, 3);
assert.doesNotMatch(home, /edit=lookbook/);
assert.match(home, /id="lookbook"/);
assert.match(home, /id="looks-track"/);
assert.equal((home.match(/id="piece-/g) ?? []).length, 4);
for (const label of ["Previous looks", "Next looks"]) {
  assert.ok(home.includes('aria-label="' + label + '"'));
}
const sheets = new Set(
  Array.from(
    home.matchAll(/href="(\/_next\/static\/[^"]+\.css)"/g),
    (m) => m[1],
  ),
);
const css = (
  await Promise.all(
    [...sheets].map(async (path) => {
      const res = await fetch(origin + path, { redirect: "error" });
      assert.equal(res.status, 200);
      return res.text();
    }),
  )
).join("\n");
assert.match(css, /position:sticky/);
assert.match(css, /scroll-snap-type:x mandatory/);
assert.match(css, /prefers-reduced-motion/);
assert.match(css, /loading-pulse/);
console.log(
  "PASS homepage anchor navigation, four looks, rail controls and production CSS",
);
for (const path of [
  "/cart",
  "/search",
  "/products/belted-trench-coat",
  "/login",
  "/register",
]) {
  const html = await page(path);
  assert.match(html, /<header class="mast">/);
  assert.match(html, /href="\/#lookbook"/);
}
assert.match(await page("/checkout"), /<nav class="purchase-nav"/);
console.log(
  "PASS storefront headers, cross-page Lookbook links and checkout navigation",
);

assert.match(home, /aria-label="Next collection"/);
assert.match(home, /class="shop-menu"/);
assert.match(detail, /Sample body measurements/);
assert.match(detail, /Complete the look/);
assert.match(detail, /ribbed-knit-sweater/);
assert.match(detail, /wide-leg-trousers/);
assert.match(detail, /SLN-TR-ESPRESSO-M/);
assert.match(css, /shop-enter/);
const menu = JSON.parse(await page("/api/discover"));
assert.equal(menu.categories.length, 4);
assert.equal(menu.items.length, 4);
const prefix = JSON.parse(await page("/api/discover?q=tren"));
assert.equal(prefix.items.length, 1);
assert.equal(prefix.items[0].title, "Belted Trench Coat");
assert.equal(prefix.items[0].price_minor, 1280000);
assert.match(prefix.items[0].photo.src, /product-media\/[a-f0-9]{32}$/);
assert.equal(prefix.items[0].photo.alt, "Camel Belted Trench Coat");
assert.equal(JSON.parse(await page("/api/discover?q=solen")).items.length, 5);
assert.equal(
  JSON.parse(await page("/api/discover?q=nosuchitem")).items.length,
  0,
);
console.log(
  "PASS campaign and menu markup, sample guide, outfit pairings, bounded prefix suggestions and prices",
);

const suggestions = await page("/search?q=tren");
assert.match(suggestions, /No exact matches/);
assert.match(suggestions, /Belted Trench Coat/);
assert.doesNotMatch(
  await page("/search?q=tren&category=knitwear"),
  /Belted Trench Coat|No exact matches/,
);
assert.doesNotMatch(await page("/search?q=linen"), /No exact matches/);
console.log(
  "PASS submitted prefix suggestions, full-word results and category isolation",
);
