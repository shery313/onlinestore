import { createServer } from "node:http";
import assert from "node:assert/strict";
import next from "next";
import { once } from "node:events";
async function listen(handler) {
  const server = createServer(handler);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return [server, "http://127.0.0.1:" + server.address().port];
}
const item = {
  slug: "sample",
  title: "Sample",
  category: "bags",
  category_name: "Bags",
  description: "Full",
  short_description: "Short",
  media: [{ key: "a".repeat(32), alt: "Front" }],
  sku: "A",
  is_primary: true,
  price_minor: 123,
  options: {},
  in_stock: true,
  seo_title: "Sample SEO",
};
let reads = 0;
const [fixture, storage] = await listen((req, res) => {
  const path = new URL(req.url, "http://localhost").pathname;
  if (path.endsWith("/storefront_variants")) reads++;
  res.setHeader("Content-Type", "application/json");
  res.end(
    JSON.stringify(
      path.endsWith("/categories") ? [{ slug: "bags", name: "Bags" }] : [item],
    ),
  );
});
const origin = "https://shop.example.invalid";
Object.assign(process.env, {
  NODE_ENV: "production",
  SENTRY_ENABLED: "false",
  APP_BASE_URL: origin,
  NEXT_PUBLIC_SUPABASE_URL: storage,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_fixture",
  STOREFRONT_INDEXING: "enabled",
});
const app = next({ dev: false, hostname: "127.0.0.1" });
try {
  await app.prepare();
  const [server, base] = await listen(app.getRequestHandler());
  try {
    async function get(path) {
      const response = await fetch(base + path, {
        headers: { "user-agent": "Googlebot", "x-nonce": "untrusted" },
      });
      const body = await response.text();
      assert.equal(response.status, 200, path);
      return { body, headers: response.headers };
    }
    const { body, headers } = await get("/products/sample");
    assert.ok(
      body.includes('rel="canonical" href="' + origin + '/products/sample"'),
    );
    assert.ok(body.includes('property="og:title" content="Sample SEO"'));
    const nonce = headers
      .get("content-security-policy")
      .match(/'nonce-([^']+)'/)[1];
    assert.notEqual(nonce, "untrusted");
    const schema = body.match(
      /<script type="application\/ld\+json" nonce="([^"]+)">([^<]+)<\/script>/,
    );
    assert.equal(schema[1], nonce);
    assert.equal(JSON.parse(schema[2]).offers.price, "1.23");
    assert.equal(reads, 1);
    assert.ok(
      (await get("/category/bags")).body.includes(
        'rel="canonical" href="' + origin + '/category/bags"',
      ),
    );
    assert.ok(
      (await get("/robots.txt")).body.includes(origin + "/sitemap.xml"),
    );
    assert.ok(
      (await get("/sitemap.xml")).body.includes(
        "<loc>" + origin + "/products/sample</loc>",
      ),
    );
    assert.ok((await get("/cart")).body.includes("noindex"));
    const redirect = await fetch(base + "/product?slug=sample&sku=A", {
      redirect: "manual",
      headers: { "user-agent": "Googlebot" },
    });
    assert.equal(redirect.headers.get("location"), "/products/sample?sku=A");
    assert.equal(redirect.status, 308);

    console.log("PASS production SEO HTTP");
  } finally {
    server.close();
  }
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  fixture.close();
  await app.close();
}
