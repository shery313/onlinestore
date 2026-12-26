import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { customerClient } from "../../src/lib/supabase/customer";
import { customerOrders } from "../../src/modules/orders/read";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { RecentOrders } from "../../src/components/storefront/recent-orders";
vi.mock("server-only", () => ({}));
const request = vi.fn();
const ref = "0123456789ABCDEF";
const order = {
  order_number: ref,
  status: "packed",
  created_at: "2026-12-25T12:30:01.123456+00:00",
  total_minor: 101,
  subtotal_minor: 101,
  discount_minor: 0,
  tax_minor: 0,
  shipping_minor: 0,
};
function setup() {
  return customerOrders(
    customerClient({ getAll: () => [], setAll: () => {} })!.db,
    "owner",
  );
}
beforeEach(() => {
  request.mockReset();
  vi.stubEnv("APP_BASE_URL", "https://store.example.invalid");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://auth.example.invalid");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_fixture");
  vi.stubGlobal("fetch", request);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
test("dashboard reads only the owner's three newest summaries and links to private tracking", async () => {
  request.mockResolvedValueOnce(
    Response.json([{ ...order, status: "shipped", address: "private field" }]),
  );
  const rows = await setup().recent();
  const params = new URL(request.mock.calls[0][0]).searchParams;
  expect(params.get("customer_id")).toBe("eq.owner");
  expect(params.get("limit")).toBe("3");
  expect(params.get("order")).toBe("created_at.desc,order_number.desc");
  expect(params.get("select")).toBe(
    "order_number,status,total_minor,created_at",
  );
  expect(rows?.[0]).not.toHaveProperty("address");
  const html = renderToStaticMarkup(createElement(RecentOrders, { rows }));
  expect(html).toContain("/account/orders/detail?reference=" + ref);
  expect(html).toContain("Track order");
  expect(html).toContain("PKR 1.01");
});
test("dashboard distinguishes no orders from malformed or unavailable history", async () => {
  for (const data of [
    [],
    [{ ...order, status: "internal" }],
    Array(4).fill(order),
    null,
  ]) {
    request.mockResolvedValueOnce(
      Response.json(data, { status: data ? 200 : 403 }),
    );
    const rows = await setup().recent();
    const html = renderToStaticMarkup(createElement(RecentOrders, { rows }));
    if (data?.length === 0) expect(html).toContain("Explore the collection");
    else {
      expect(html).toContain('role="alert"');
      expect(html).not.toContain(ref);
    }
  }
});
test("pages scope the owner and fetch one extra row", async () => {
  request.mockResolvedValueOnce(Response.json(Array(11).fill(order)));
  const result = await setup().list("2");
  expect(result?.rows).toHaveLength(10);
  expect(result?.more).toBe(true);
  const params = new URL(request.mock.calls[0][0]).searchParams;
  expect(params.get("customer_id")).toBe("eq.owner");
  expect(params.get("offset")).toBe("10");
  expect(params.get("limit")).toBe("11");
});
test("invalid and invisible references never fetch snapshots", async () => {
  const orders = setup();
  expect(await orders.detail("invalid")).toBeNull();
  request.mockResolvedValueOnce(Response.json([]));
  expect(await orders.detail(ref)).toBeNull();
  expect(request).toHaveBeenCalledTimes(1);
  expect(
    new URL(request.mock.calls[0][0]).searchParams.get("customer_id"),
  ).toBe("eq.owner");
});
test("rejects unsafe money", async () => {
  request.mockResolvedValueOnce(
    Response.json([{ ...order, total_minor: 1.1 }]),
  );
  expect(await setup().detail(ref)).toBe("failed");
});
test("reads a receipt with tracking and no private fields", async () => {
  for (const result of [
    [order],
    [
      {
        title: "Test",
        sku: "S",
        quantity: 1,
        unit_price_minor: 101,
        line_total_minor: 101,
      },
    ],
    {
      recipient_name: "Fixture",
      address_line: "Test",
      city: "City",
      region: "Region",
    },
    [order],
    [{ courier: "Test", tracking_code: "TRACK" }],
  ])
    request.mockResolvedValueOnce(Response.json(result));
  expect(await setup().detail(ref)).toMatchObject({
    total_minor: 101,
    shipments: [{ tracking_code: "TRACK" }],
  });
  for (const [url] of request.mock.calls) {
    const params = new URL(url).searchParams;
    expect(params.get("order_number")).toBe("eq." + ref);
    expect(params.get("select")).not.toMatch(/phone|reason|actor|hash|\*/);
  }
});
