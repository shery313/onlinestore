import { createFixture, sql } from "./fixture.mjs";
import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import sharp from "sharp";
const host = "127.0.0.1";
const garments = process.argv.includes("--garments")
  ? await import("./garments.mjs")
  : null;
const port = garments ? 3224 : 3194;
const origin = "http://" + host + ":" + port;
const api = "http://" + host + ":" + (port + 1);
Object.assign(process.env, {
  NODE_ENV: "production",
  STOREFRONT_ANNOUNCEMENT: garments ? "Preview" : "",
  LOCAL_PREVIEW_COUPON: garments ? JSON.stringify(garments.coupon) : "",
  LOCAL_PREVIEW_DELIVERY: garments ? JSON.stringify(garments.address) : "",
  CART_SIGNING_SECRET: randomBytes(32).toString("hex"),
  APP_BASE_URL: origin,
  NEXT_PUBLIC_SUPABASE_URL: api,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_fixture",
  SENTRY_ENABLED: "false",
  STOREFRONT_INDEXING: "disabled",
  STOREFRONT_BEST_SELLERS: garments
    ? garments.bestSellers.join(",")
    : "fixture-product",
});
const db = await createFixture();
const images = await garments?.seedGarments(db);
if (garments) {
  await db.exec(`
update public.delivery_offer set threshold_minor=1500000;
insert into public.coupons(code,percent_off,minimum_minor,starts_at,ends_at,max_uses,enabled,advertised)
values ('STYLE10',10,300000,now()-interval '10 minutes',now()+interval '12 hours',100,true,true);
insert into public.coupons(code,percent_off,minimum_minor,starts_at,ends_at,max_uses,enabled,advertised,first_product,second_product)
select 'PAIR15',15,1000000,now()-interval '20 minutes',now()+interval '7 days',100,true,true,a.id,b.id from public.products a,public.products b
where a.slug='belted-trench-coat' and b.slug='ribbed-knit-sweater';`);
  const { code, amountMinor, minimumMinor } = garments.coupon;
  await db.query(
    "insert into public.coupons(code, amount_minor, minimum_minor, starts_at, ends_at, max_uses, enabled) values ($1,$2,$3,now()-interval '1 hour',now()+interval '30 days',100,true)",
    [code, amountMinor, minimumMinor],
  );
}
if (!garments) {
  await db.exec(await sql("fixtures/catalog.local.sql"));
  await db.exec(`
insert into public.product_media(product_id,storage_key,alt_text,sort_order)
select id,repeat('b',32),'Synthetic preview',0 from public.products;`);
}
await db.query(
  "insert into public.shipping_rates(city,region,method,fee_minor,cod_limit_minor,prices_tax_inclusive,enabled) values($1,$2,$3,15000,100000000,true,true)",
  [
    garments?.address.city ?? "Test",
    garments?.address.region ?? "Test",
    garments ? "Standard delivery" : "Sample shipping",
  ],
);
await db.exec("set role anon");
const image = await sharp({
  create: { width: 640, height: 640, channels: 3, background: "#507863" },
})
  .webp()
  .toBuffer();
createServer(async (req, res) => {
  if (req.headers.host !== new URL(api).host) return res.writeHead(403).end();
  const url = new URL(req.url, api);
  const media = url.pathname.match(
    /^\/storage\/v1\/object\/public\/product-media\/([a-f0-9]{32})\/(?:160|640|1600)\.webp$/,
  );
  if (media) {
    const bytes = images ? images.get(media[1]) : image;
    if (!bytes) return res.writeHead(404).end();
    return res.writeHead(200, { "Content-Type": "image/webp" }).end(bytes);
  }
  res.setHeader("Content-Type", "application/json");
  try {
    if (
      req.method === "GET" &&
      url.pathname === "/rest/v1/storefront_variants"
    ) {
      const sku = url.searchParams.get("sku");
      if (sku) {
        const keys =
          sku.startsWith("in.(") && sku.endsWith(")")
            ? sku.slice(4, -1).split(",")
            : [];
        if (!keys.length || keys.length > 30)
          return res.writeHead(400).end("{}");
        const data = await db.query(
          "select * from public.storefront_variants where sku=any($1::text[]) limit 30",
          [keys],
        );
        return res.end(JSON.stringify(data.rows));
      }
      const filter = url.searchParams.get("slug") ?? "";
      const slugs =
        filter.startsWith("in.(") && filter.endsWith(")")
          ? filter.slice(4, -1).split(",")
          : filter.startsWith("eq.")
            ? [filter.slice(3)]
            : [];
      if (!slugs.length || slugs.length > 4)
        return res.writeHead(400).end("{}");
      const data = await db.query(
        "select * from public.storefront_variants where slug=any($1::text[]) and ($2=false or is_primary) order by sku limit 101",
        [slugs, url.searchParams.get("is_primary") === "eq.true"],
      );
      return res.end(JSON.stringify(data.rows));
    }
    if (req.method === "GET" && url.pathname === "/rest/v1/categories")
      return res.end(
        JSON.stringify(
          (
            await db.query(
              "select name,slug from public.categories order by sort_order,slug",
            )
          ).rows,
        ),
      );
    if (req.method !== "POST") return res.writeHead(404).end();
    let body = "";
    for await (const chunk of req) {
      body += chunk;
      if (body.length > 8192) throw Error();
    }
    const x = JSON.parse(body);
    let data;
    if (url.pathname === "/rest/v1/rpc/suggest_catalog")
      return res.end(
        JSON.stringify(
          (await db.query("select * from public.suggest_catalog($1)", [x.term]))
            .rows,
        ),
      );
    if (url.pathname === "/rest/v1/rpc/search_catalog")
      return res.end(
        JSON.stringify(
          (
            await db.query(
              "select * from public.search_catalog($1,$2,$3,$4,$5,$6,$7,$8)",
              [
                x.term,
                x.group_slug,
                x.minimum,
                x.maximum,
                x.available_only,
                x.attribute_value,
                x.ordering,
                x.page_number,
              ],
            )
          ).rows,
        ),
      );
    if (url.pathname === "/rest/v1/rpc/promotion_board")
      data = await db.query("select public.promotion_board() d");
    else if (url.pathname === "/rest/v1/rpc/product_reviews")
      data = await db.query("select public.product_reviews($1,$2) d", [
        x.item,
        x.page_no,
      ]);
    else if (url.pathname === "/rest/v1/rpc/shopping_cart") {
      data = await db.query(
        "select public.shopping_cart($1,$2,$3,$4,$5,$6) d",
        [
          x.operation,
          x.guest_token,
          x.item_id ?? null,
          x.units ?? null,
          x.product_slug ?? null,
          x.item_sku ?? null,
        ],
      );
    } else if (url.pathname === "/rest/v1/rpc/cart_coupon") {
      data = await db.query("select public.cart_coupon($1,$2,$3) d", [
        x.guest_token,
        x.operation,
        x.code ?? null,
      ]);
    } else if (url.pathname === "/rest/v1/rpc/cod_checkout") {
      if (
        garments &&
        Object.entries(garments.address).some(
          ([key, expected]) => x.delivery?.[key] !== expected,
        )
      )
        return res.end(JSON.stringify({ error: "invalid" }));
      data = await db.query(
        "select public.cod_checkout($1,$2::jsonb,$3,$4) d",
        [
          x.guest_token,
          JSON.stringify(garments?.address ?? x.delivery),
          x.request_id,
          x.accepted_quote ?? null,
        ],
      );
    } else return res.writeHead(404).end();
    res.end(JSON.stringify(data.rows[0].d));
  } catch {
    res.writeHead(400).end("{}");
  }
}).listen(port + 1, host);
const next = (await import("next")).default;
const app = next({ dev: false, hostname: host, port });
await app.prepare();
const handle = app.getRequestHandler();
createServer((req, res) => {
  if (
    req.headers.host !== new URL(origin).host ||
    (req.method === "POST" && req.headers.origin !== origin)
  )
    return res.writeHead(403).end();
  if (garments) res.setHeader("X-Store-Fixture", "garments");
  return handle(req, res);
}).listen(port, host, () =>
  console.log("Disposable checkout preview ready", origin),
);
