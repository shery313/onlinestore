import { GET as suggest } from "../../src/app/api/discover/route";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
  catalog,
  product,
  bestSellers,
  variantPhotos,
} from "../../src/modules/catalog/read";
import { GET } from "../../src/app/api/search/route";
vi.mock("server-only", () => ({}));
const request = vi.fn();
const row = {
  media: [],
  slug: "sample",
  title: "Sample",
  category_name: "Test",
  short_description: "Short",
  description: "Full",
  price_minor: 123,
  sku: "S",
  options: { size: "Small" },
  is_primary: true,
  in_stock: true,
};
beforeEach(() => {
  request.mockReset();
  vi.stubEnv("APP_BASE_URL", "https://store.example.invalid");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://auth.example.invalid");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_fixture");
  vi.stubGlobal("fetch", request);
});
test("only opaque media keys on the configured storage origin", async () => {
  request.mockResolvedValueOnce(
    Response.json([{ ...row, media: [{ key: "a".repeat(32), alt: "Side" }] }]),
  );
  expect(await product({ slug: "sample" })).toMatchObject({
    selected: {
      media: [
        {
          alt: "Side",
          src:
            "https://auth.example.invalid/storage/v1/object/public/product-media/" +
            "a".repeat(32),
        },
      ],
    },
  });
  request.mockResolvedValueOnce(
    Response.json([
      { ...row, media: [{ key: "https://other.invalid/a.svg", alt: "Side" }] },
    ]),
  );
  expect(await product({ slug: "sample" })).toBe("failed");
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
test("bag photos use one bounded public lookup for the exact SKU and product", async () => {
  const media = [{ key: "a".repeat(32), alt: "Espresso coat" }];
  request.mockResolvedValueOnce(
    Response.json([
      { slug: "coat", sku: "ESP-L", media },
      { slug: "trousers", sku: "SAND-S", media },
      { slug: "coat", sku: "OAT-M", media: [{ key: "../other", alt: "Bad" }] },
    ]),
  );
  const photos = await variantPhotos([
    { slug: "coat", sku: "ESP-L" },
    { slug: "coat", sku: "SAND-S" },
    { slug: "coat", sku: "OAT-M" },
    { slug: null, sku: null },
    { slug: "coat", sku: "ESP-L" },
  ]);
  expect(request).toHaveBeenCalledTimes(1);
  const query = new URL(request.mock.calls[0][0]).searchParams;
  expect(query.get("select")).toBe("slug,sku,media");
  expect(query.get("sku")).toBe("in.(ESP-L,SAND-S,OAT-M)");
  expect(query.get("limit")).toBe("3");
  expect([...photos.keys()]).toEqual(["ESP-L"]);
  expect(photos.get("ESP-L")?.alt).toBe("Espresso coat");
});
test("bag photos skip empty, malformed or oversized lookups and tolerate outages", async () => {
  expect((await variantPhotos([])).size).toBe(0);
  expect((await variantPhotos([{ slug: "coat", sku: "A,B" }])).size).toBe(0);
  expect(
    (
      await variantPhotos(
        Array.from({ length: 31 }, (_, i) => ({
          slug: "coat",
          sku: String(i),
        })),
      )
    ).size,
  ).toBe(0);
  expect(request).not.toHaveBeenCalled();
  request.mockResolvedValueOnce(Response.json({}, { status: 503 }));
  expect((await variantPhotos([row])).size).toBe(0);
  expect(request).toHaveBeenCalledTimes(1);
});
test("category, exact paisa, availability and page reach the search function", async () => {
  request
    .mockResolvedValueOnce(Response.json([]))
    .mockResolvedValueOnce(Response.json(Array(13).fill(row)));
  const data = await catalog({
    page: "2",
    category: "test",
    sort: "low",
    q: " tote ",
    min: "1.01",
    max: "90071992547409.91",
    stock: "1",
    option: "Large",
  });
  expect(data).toMatchObject({ more: true, page: 2 });
  expect(request.mock.calls[1][0]).toContain("/rpc/search_catalog");
  expect(JSON.parse(request.mock.calls[1][1].body)).toEqual({
    term: "tote",
    group_slug: "test",
    minimum: 101,
    maximum: Number.MAX_SAFE_INTEGER,
    available_only: true,
    attribute_value: "Large",
    ordering: "low",
    page_number: 2,
  });
});
test.each([
  "min=-1",
  "max=1.001",
  "min=2&max=1",
  "max=90071992547409.92",
  "q=x&q=y",
  "stock=0",
])("invalid search %s avoids database requests", async (query) => {
  const response = await GET(
    new Request("https://store.example.invalid/api/search?" + query),
  );
  expect(response.status).toBe(400);
  expect(request).not.toHaveBeenCalled();
});
test("empty search response is bounded and public", async () => {
  request
    .mockResolvedValueOnce(Response.json([]))
    .mockResolvedValueOnce(Response.json([]));
  expect(
    await (
      await GET(
        new Request("https://store.example.invalid/api/search?q=unknown"),
      )
    ).json(),
  ).toEqual({ items: [], page: 1, more: false });
});
test("empty category selects all, malformed inputs never reach storage", async () => {
  expect(await catalog({ page: "-2" })).toBe("invalid");
  expect(await product({ slug: "bad/slug" })).toBeNull();
  expect(request).not.toHaveBeenCalled();
  request
    .mockResolvedValueOnce(Response.json([]))
    .mockResolvedValueOnce(Response.json([]));
  expect(await catalog({ category: "" })).toMatchObject({ items: [] });
});
test("exact variant changes price and availability, unknown SKU fails closed", async () => {
  request.mockImplementation(() =>
    Promise.resolve(
      Response.json([
        row,
        {
          ...row,
          sku: "L",
          is_primary: false,
          price_minor: 456,
          in_stock: false,
        },
      ]),
    ),
  );
  expect(await product({ slug: "sample", sku: "L" })).toMatchObject({
    selected: { price_minor: 456, in_stock: false },
  });
  expect(await product({ slug: "sample", sku: "X" })).toBeNull();
});
test("rejects malformed public prices", async () => {
  request.mockResolvedValueOnce(Response.json([{ ...row, price_minor: 0.5 }]));
  expect(await product({ slug: "sample" })).toBe("failed");
});
test("curated shelf uses published primary variants in configured order", async () => {
  vi.stubEnv("STOREFRONT_BEST_SELLERS", "second, sample,second,missing");
  request.mockResolvedValueOnce(
    Response.json([row, { ...row, slug: "second" }, { ...row, slug: "extra" }]),
  );
  const items = await bestSellers();
  expect(items.map((item) => item.slug)).toEqual(["second", "sample"]);
  expect(request.mock.calls[0][0]).toContain("is_primary=eq.true");
  expect(request.mock.calls[0][0]).toContain("limit=4");
});
test.each(["", "invalid slug", "a,b,c,d,e"])(
  "invalid shelf %s falls back without querying",
  async (raw) => {
    vi.stubEnv("STOREFRONT_BEST_SELLERS", raw);
    expect(await bestSellers()).toEqual([]);
    expect(request).not.toHaveBeenCalled();
  },
);

test("discovery validates and bounds prefixes before accessing the catalog", async () => {
  for (const search of [
    "?q=x",
    "?q=a&q=b",
    "?q=" + "z".repeat(61),
    "?q=shirt&sku=TEST",
    "?unexpected=yes",
  ]) {
    const result = await suggest(
      new Request("https://store.example.invalid/api/discover" + search),
    );
    expect(result.status).toBe(400);
  }
  expect(request).not.toHaveBeenCalled();
});
test("suggestions expose only public shopping fields", async () => {
  request.mockResolvedValueOnce(
    Response.json([
      { ...row, description: "Not needed", pair_with: ["other"] },
    ]),
  );
  const result = await suggest(
    new Request("https://store.example.invalid/api/discover?q=sa"),
  );
  expect(result.status).toBe(200);
  expect(result.headers.get("cache-control")).toBe("no-store");
  expect(await result.json()).toEqual({
    categories: [],
    items: [
      {
        title: "Sample",
        slug: "sample",
        sku: "S",
        photo: null,
        category_name: "Test",
        in_stock: true,
        price_minor: 123,
      },
    ],
  });
  expect(request.mock.calls[0][0]).toContain("rpc/suggest_catalog");
});
test("oversize suggestion payload fails closed", async () => {
  request.mockResolvedValueOnce(Response.json(Array(6).fill(row)));
  expect(
    (
      await suggest(
        new Request("https://store.example.invalid/api/discover?q=sa"),
      )
    ).status,
  ).toBe(503);
});
test("invalid optional measurements or pairing data leave a product shoppable", async () => {
  request.mockResolvedValueOnce(
    Response.json([
      {
        ...row,
        pair_with: ["../bad"],
        size_guide: {
          rows: [
            { size: "M", chest: [90, 80], waist: [65, 70], hips: [90, 95] },
          ],
        },
      },
    ]),
  );
  expect(await product({ slug: "sample" })).toMatchObject({
    selected: { sku: "S", pair_with: null, size_guide: null },
  });
});
