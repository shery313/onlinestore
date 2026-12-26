import { expect, test, vi, beforeEach } from "vitest";
import {
  cartCoupon,
  previewCoupon,
} from "../../src/modules/cart-checkout/coupon";
import {
  checkout,
  previewDelivery,
} from "../../src/modules/cart-checkout/checkout";
vi.mock("server-only", () => ({}));
const mock = vi.hoisted(() => ({
  headers: vi.fn(),
  customer: vi.fn(),
  identity: vi.fn(),
  rpc: vi.fn(),
}));
vi.mock("next/headers", () => ({ headers: mock.headers }));
vi.mock("../../src/lib/supabase/request", () => ({
  requestCustomer: mock.customer,
}));
vi.mock("../../src/modules/cart-checkout/cart", () => ({
  cartIdentity: mock.identity,
}));
const origin = "https://store.example.invalid";
function form() {
  const f = new FormData();
  for (const [k, v] of Object.entries({
    request_id: "00000000-0000-4000-8000-000000000001",
    action_type: "review",
    phone: "0000000",
    recipient_name: "Fixture",
    address_line: "Test",
    city: "Test",
    region: "Test",
    email: "",
    notes: "",
    total: "1",
    fee: "0",
  }))
    f.set(k, v);
  return f;
}
beforeEach(() => {
  vi.resetAllMocks();
  mock.headers.mockResolvedValue(new Headers({ origin }));
  mock.customer.mockResolvedValue({ appOrigin: origin, db: { rpc: mock.rpc } });
  mock.identity.mockResolvedValue({ signedIn: true, token: null });
});
test("review ignores browser amounts and uses verified identity", async () => {
  mock.rpc.mockResolvedValue({ data: { error: "zone" } });
  expect(await checkout(form())).toMatchObject({ error: "zone" });
  const [name, args] = mock.rpc.mock.calls[0];
  expect(name).toBe("cod_checkout");
  expect(args.guest_token).toBeNull();
  expect(args.accepted_quote).toBeNull();
  expect(args.delivery).not.toHaveProperty("total");
  expect(args.delivery).not.toHaveProperty("fee");
});
test("invalid delivery and missing quote never reach SQL", async () => {
  const f = form();
  f.set("phone", "123");
  expect(await checkout(f)).toEqual({ error: "invalid" });
  const p = form();
  p.set("action_type", "place");
  expect(await checkout(p)).toMatchObject({ error: "invalid" });
  expect(mock.rpc).not.toHaveBeenCalled();
});
test("rejects foreign origins and missing cart", async () => {
  mock.headers.mockResolvedValueOnce(new Headers());
  expect(await checkout(form())).toEqual({ error: "failed" });
  mock.identity.mockResolvedValue(null);
  expect(await checkout(form())).toEqual({ error: "cart" });
  expect(mock.rpc).not.toHaveBeenCalled();
});
test("placement returns only public confirmation", async () => {
  const f = form();
  f.set("action_type", "place");
  f.set("quote", "a".repeat(64));
  mock.rpc.mockResolvedValue({
    data: {
      reference: "ABCDEF0123456789",
      status: "pending_confirmation",
      internal: "private",
    },
  });
  expect(await checkout(f)).toEqual({
    receipt: { reference: "ABCDEF0123456789", status: "pending_confirmation" },
  });
});

test("coupon operations use the verified cart, canonical code and no submitted totals", async () => {
  mock.identity.mockResolvedValue({ signedIn: false, token: "b".repeat(64) });
  const input = new FormData();
  input.set("operation", "apply");
  input.set("code", "  solen500 ");
  input.set("total", "1");
  input.set("discount", "800000");
  input.set("guest_token", "forged");
  mock.rpc.mockResolvedValueOnce({
    data: { code: "SOLEN500", discount: 50000 },
  });
  expect(await cartCoupon(input)).toEqual({
    code: "SOLEN500",
    discount: 50000,
  });
  expect(mock.rpc).toHaveBeenCalledWith("cart_coupon", {
    guest_token: "b".repeat(64),
    operation: "apply",
    code: "SOLEN500",
  });
  input.set("operation", "remove");
  mock.rpc.mockResolvedValueOnce({ data: { code: null, discount: 0 } });
  expect(await cartCoupon(input)).toEqual({ code: null, discount: 0 });
  expect(mock.rpc).toHaveBeenLastCalledWith("cart_coupon", {
    guest_token: "b".repeat(64),
    operation: "remove",
    code: null,
  });
});
test("coupon attempts require same origin, cart identity and valid commands", async () => {
  const input = new FormData();
  input.set("operation", "apply");
  input.set("code", "SOLEN500");
  mock.headers.mockResolvedValueOnce(
    new Headers({ origin: "https://other.example.invalid" }),
  );
  expect(await cartCoupon(input)).toEqual({ error: "failed" });
  mock.identity.mockResolvedValueOnce({ signedIn: false, token: null });
  expect(await cartCoupon(input)).toEqual({ error: "cart" });
  input.set("code", "bad code");
  expect(await cartCoupon(input)).toEqual({ error: "invalid" });
  input.set("operation", "read");
  expect(await cartCoupon(input)).toEqual({ error: "invalid" });
  expect(mock.rpc).not.toHaveBeenCalled();
});
test("coupon reads handle expired offers, limits and invalid responses safely", async () => {
  mock.rpc
    .mockResolvedValueOnce({ data: { error: "coupon" } })
    .mockResolvedValueOnce({ data: { error: "limited" } })
    .mockResolvedValueOnce({ data: { code: "SOLEN500", discount: -1 } })
    .mockResolvedValueOnce({ data: { code: null, discount: 50000 } })
    .mockResolvedValueOnce({ error: { message: "not public" } });
  expect(await cartCoupon()).toEqual({ error: "coupon" });
  expect(mock.rpc).toHaveBeenCalledWith("cart_coupon", {
    operation: "read",
    code: null,
    guest_token: null,
  });
  expect(await cartCoupon()).toEqual({ error: "limited" });
  for (let i = 0; i < 3; i++)
    expect(await cartCoupon()).toEqual({ error: "failed" });
});
test("checkout takes its discount and coupon only from the database review", async () => {
  const input = form();
  input.set("coupon", "FORGED");
  input.set("discount", "999999");
  const review = {
    quote: "c".repeat(64),
    method: "Standard",
    subtotal: 1280000,
    discount: 50000,
    coupon: "SOLEN500",
    fee: 15000,
    total: 1245000,
    items: [{ title: "Coat", sku: "TEST", price: 1280000, quantity: 1 }],
  };
  mock.rpc
    .mockResolvedValueOnce({ data: review })
    .mockResolvedValueOnce({ data: { ...review, total: 1 } })
    .mockResolvedValueOnce({ data: { error: "coupon" } });
  expect((await checkout(input)).review).toEqual(review);
  expect(JSON.stringify(mock.rpc.mock.calls[0])).not.toContain("FORGED");
  expect((await checkout(input)).error).toBe("failed");
  expect((await checkout(input)).error).toBe("coupon");
});
test("the advertised coupon is confined to the disposable preview pair", () => {
  const offer = { code: "SOLEN500", amountMinor: 50000, minimumMinor: 300000 };
  const env = {
    APP_BASE_URL: "http://127.0.0.1:3224",
    NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:3225",
    LOCAL_PREVIEW_COUPON: JSON.stringify(offer),
  };
  expect(previewCoupon(env)).toEqual(offer);
  expect(previewCoupon({ ...env, APP_BASE_URL: origin })).toBeUndefined();
  expect(
    previewCoupon({ ...env, NEXT_PUBLIC_SUPABASE_URL: origin }),
  ).toBeUndefined();
  expect(previewCoupon({ ...env, LOCAL_PREVIEW_COUPON: "{}" })).toBeUndefined();
});

test("only the disposable shop and database can prefill synthetic delivery details", () => {
  const env = {
    APP_BASE_URL: "http://127.0.0.1:3224",
    NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:3225",
    LOCAL_PREVIEW_DELIVERY: JSON.stringify(Object.fromEntries(form())),
  };
  expect(previewDelivery(env)).toMatchObject({
    recipient_name: "Fixture",
    phone: "0000000",
  });
  expect(previewDelivery({ ...env, APP_BASE_URL: origin })).toBeUndefined();
  expect(
    previewDelivery({
      ...env,
      NEXT_PUBLIC_SUPABASE_URL: "https://db.example.invalid",
    }),
  ).toBeUndefined();
  expect(
    previewDelivery({ ...env, LOCAL_PREVIEW_DELIVERY: "{" }),
  ).toBeUndefined();
  expect(
    previewDelivery({ ...env, LOCAL_PREVIEW_DELIVERY: "{}" }),
  ).toBeUndefined();
});
