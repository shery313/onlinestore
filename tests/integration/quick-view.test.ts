import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { GET } from "../../src/app/api/quick-view/route";

vi.mock("server-only", () => ({}));
const fetchData = vi.fn();
const variant = {
  title: "Sample Coat",
  slug: "sample-coat",
  short_description: "Outerwear",
  description: "Long product page description",
  category_name: "Outerwear",
  is_primary: true,
  sku: "COAT-S",
  options: { Color: "Oat", Size: "S" },
  price_minor: 240000,
  in_stock: true,
  media: [{ key: "a".repeat(32), alt: "Oat coat" }],
};
const url = "https://store.example.invalid/api/quick-view?";

beforeEach(() => {
  vi.stubEnv("APP_BASE_URL", "https://store.example.invalid");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://catalog.example.invalid");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_fixture");
  vi.stubGlobal("fetch", fetchData.mockReset());
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

test("one public read returns selectable variants with only their first photo and availability", async () => {
  const other = {
    ...variant,
    is_primary: false,
    sku: "COAT-M",
    options: { Color: "Oat", Size: "M" },
    price_minor: 240100,
    in_stock: false,
    media: [],
  };
  fetchData.mockResolvedValueOnce(
    Response.json([
      {
        ...variant,
        media: [...variant.media, { key: "b".repeat(32), alt: "Back" }],
      },
      other,
    ]),
  );
  const response = await GET(
    new Request(url + "slug=sample-coat&price_minor=0&in_stock=true"),
  );
  expect(fetchData).toHaveBeenCalledTimes(1);
  const query = new URL(fetchData.mock.calls[0][0]);
  expect(query.pathname).toBe("/rest/v1/storefront_variants");
  expect(query.searchParams.get("limit")).toBe("101");
  expect(query.searchParams.get("slug")).toBe("eq.sample-coat");
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({
    title: "Sample Coat",
    variants: [
      {
        sku: variant.sku,
        options: variant.options,
        price_minor: 240000,
        in_stock: true,
        photo: {
          src:
            "https://catalog.example.invalid/storage/v1/object/public/product-media/" +
            "a".repeat(32),
          alt: "Oat coat",
        },
      },
      {
        sku: other.sku,
        options: other.options,
        price_minor: 240100,
        in_stock: false,
        photo: null,
      },
    ],
  });
});

test("missing, malformed or ambiguous quick view requests never reach the database", async () => {
  for (const query of ["", "slug=bad/slug", "slug=a&slug=b"]) {
    const response = await GET(new Request(url + query));
    expect(response.ok).toBe(false);
    expect(await response.text()).toBe("");
  }
  expect(fetchData).not.toHaveBeenCalled();
});

test("unavailable products, inconsistent results and oversized or invalid media responses fail closed", async () => {
  for (const data of [
    [],
    [{ ...variant, slug: "another" }],
    Array(101).fill(variant),
    [{ ...variant, media: [{ key: "outside", alt: "image" }] }],
  ]) {
    fetchData.mockResolvedValueOnce(Response.json(data));
    const response = await GET(new Request(url + "slug=sample-coat"));
    expect([404, 503]).toContain(response.status);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.text()).toBe("");
  }
});
