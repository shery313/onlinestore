import { afterEach, beforeEach, expect, test, vi } from "vitest";
import robots from "@/app/robots";
import { GET as sitemap } from "@/app/sitemap.xml/route";
import { GET as legacy } from "@/app/product/route";
import { productSchema, productMetadata } from "@/modules/catalog/seo";
vi.mock("server-only", () => ({}));
const request = vi.fn();
beforeEach(() => {
  request.mockReset();
  vi.stubGlobal("fetch", request);
  vi.stubEnv("APP_BASE_URL", "https://shop.example.invalid");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://auth.example.invalid");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_fixture");
  vi.stubEnv("STOREFRONT_INDEXING", "enabled");
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
test.each([
  ["disabled", "https://shop.example.invalid"],
  ["enabled", "http://localhost:3000"],
])("index control %s on %s", async (flag, base) => {
  vi.stubEnv("APP_BASE_URL", base);
  vi.stubEnv("STOREFRONT_INDEXING", flag);
  expect(robots().rules).toMatchObject({ disallow: "/" });
  expect(await (await sitemap()).text()).not.toContain("<loc>");
  expect(request).not.toHaveBeenCalled();
});
test("sitemap fails closed on malformed catalog rows", async () => {
  request
    .mockResolvedValueOnce(Response.json([{ slug: "bags" }]))
    .mockResolvedValueOnce(Response.json([{ slug: "</loc>" }]));
  const response = await sitemap();
  expect(response.status).toBe(503);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
});
test("schema safely includes variant details while canonical stays stable", () => {
  const row = {
    slug: "sample",
    title: "</script><script>",
    category_name: "Bags",
    description: "Full",
    short_description: "Short",
    media: [],
    sku: "A&B",
    is_primary: false,
    price_minor: 5,
    options: {},
    in_stock: false,
  };
  const json = productSchema(row)!;
  expect(json).not.toContain("<");
  expect(JSON.parse(json)).toMatchObject({
    name: row.title,
    url: "https://shop.example.invalid/products/sample?sku=A%26B",
    offers: {
      price: "0.05",
      priceCurrency: "PKR",
      availability: "https://schema.org/OutOfStock",
    },
  });
  expect(productMetadata(row).alternates?.canonical).toBe(
    "https://shop.example.invalid/products/sample",
  );
});
test("legacy redirect rejects ambiguous slugs and encodes SKU", () => {
  const redirect = (query: string) =>
    legacy(new Request("https://example.invalid/product?" + query));
  expect(redirect("slug=one&slug=two").status).toBe(404);
  expect(redirect("slug=../cart").status).toBe(404);
  expect(redirect("slug=one&sku=A%26B").headers.get("location")).toBe(
    "/products/one?sku=A%26B",
  );
});
