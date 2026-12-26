import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { cart, subtotal } from "../../src/modules/cart-checkout/cart";
vi.mock("server-only", () => ({}));
const mock = vi.hoisted(() => ({
  cookies: vi.fn(),
  headers: vi.fn(),
  client: vi.fn(),
}));
vi.mock("next/headers", () => mock);
vi.mock("../../src/lib/supabase/request", () => ({
  requestCustomer: mock.client,
}));
const rpc = vi.fn(),
  getUser = vi.fn(),
  set = vi.fn(),
  get = vi.fn(),
  getAll = vi.fn();
const origin = "https://store.example.invalid";
const line = {
  id: "00000000-0000-4000-8000-000000000001",
  sku: "TEST",
  title: "Fixture",
  slug: "fixture",
  price: 125,
  options: {},
  available: true,
  quantity: 2,
};
function form() {
  const data = new FormData();
  for (const [key, value] of Object.entries({
    operation: "add",
    item_sku: "TEST",
    product_slug: "fixture",
    units: "2",
    price: "1",
    customer_id: "fake",
  }))
    data.set(key, value);
  return data;
}
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("CART_SIGNING_SECRET", "x".repeat(32));
  mock.cookies.mockResolvedValue({ set, get, getAll });
  getAll.mockReturnValue([]);
  mock.headers.mockResolvedValue(new Headers({ origin }));
  mock.client.mockResolvedValue({
    db: { rpc },
    auth: { getUser },
    appOrigin: origin,
  });
  rpc.mockResolvedValue({ data: { items: [line] }, error: null });
});
afterEach(() => vi.unstubAllEnvs());
test("guest cookie survives reads and tampering fails closed", async () => {
  expect(await cart(form())).toEqual({ items: [line] });
  const [, cookie, flags] = set.mock.calls[0];
  expect(flags).toMatchObject({
    httpOnly: true,
    secure: true,
    sameSite: "lax",
  });
  expect(rpc.mock.calls[0][1]).toEqual({
    operation: "add",
    product_slug: "fixture",
    item_sku: "TEST",
    units: 2,
    guest_token: expect.stringMatching(/^[a-f0-9]{64}$/),
  });
  get.mockReturnValue({ value: cookie });
  await cart();
  expect(rpc.mock.calls[1][1].guest_token).toBe(
    rpc.mock.calls[0][1].guest_token,
  );
  get.mockReturnValue({
    value: cookie.replace(/^./, (x: string) => (x === "a" ? "b" : "a")),
  });
  expect(await cart()).toEqual({ items: [] });
  expect(rpc).toHaveBeenCalledTimes(2);
});
test("invalid quantity and origin do not reach storage", async () => {
  const data = form();
  data.set("units", "1.5");
  expect(await cart(data)).toEqual({ error: "invalid" });
  mock.headers.mockResolvedValue(
    new Headers({ origin: "https://other.invalid" }),
  );
  expect(await cart(form())).toEqual({ error: "failed" });
  expect(rpc).not.toHaveBeenCalled();
});
test("account requests require a verified session and omit guest token", async () => {
  getAll.mockReturnValue([{ name: "store-customer.0" }]);
  getUser.mockResolvedValueOnce({ data: { user: null }, error: true });
  expect(await cart()).toEqual({ error: "failed" });
  expect(rpc).not.toHaveBeenCalled();
  getUser.mockResolvedValue({
    data: { user: { id: "fixture", email: "test@example.invalid" } },
  });
  await cart();
  expect(rpc).toHaveBeenCalledWith("shopping_cart", {
    operation: "read",
    guest_token: null,
  });
});
test("incomplete or unsafe carts have no misleading subtotal", () => {
  expect(subtotal([line, { ...line, price: 101 }])).toBe(452);
  expect(subtotal([{ ...line, available: false }])).toBeNull();
  expect(subtotal([{ ...line, price: Number.MAX_SAFE_INTEGER }])).toBeNull();
});
test("database failures are redacted", async () => {
  rpc.mockResolvedValue({ error: { message: "internal error" } });
  expect(await cart(form())).toEqual({ error: "failed" });
});
