import { test, expect, vi, beforeEach } from "vitest";
import {
  changeDiscount,
  schedule,
} from "../../src/modules/cart-checkout/discounts";
const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  permission: vi.fn(),
  origin: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: () => ({ get: mocks.origin }) }));
vi.mock("../../src/lib/supabase/request", () => ({
  requestSession: () => ({
    appOrigin: "https://store.invalid",
    db: { rpc: mocks.rpc },
  }),
}));
vi.mock("../../src/modules/identity/staff", () => ({
  hasStaffPermission: mocks.permission,
}));
function offer() {
  const f = new FormData();
  for (const [k, v] of Object.entries({
    op: "schedule",
    token: "eid500",
    amount: "500",
    minimum: "3000",
    begins: "2030-01-01T12:00",
    expires: "2030-01-02T12:00",
    cap: "100",
  }))
    f.set(k, v);
  return f;
}
beforeEach(() => {
  vi.clearAllMocks();
  mocks.permission.mockResolvedValue(true);
  mocks.origin.mockReturnValue("https://store.invalid");
  mocks.rpc.mockResolvedValue({ data: "ok" });
});
test("publish in PKT and integer paisa", async () => {
  expect(await changeDiscount(offer())).toBe("ok");
  expect(mocks.rpc).toHaveBeenCalledWith("change_discount", {
    op: "schedule",
    token: "EID500",
    amount: 50000,
    minimum: 300000,
    begins: "2030-01-01T12:00:00+05:00",
    expires: "2030-01-02T12:00:00+05:00",
    cap: 100,
  });
});
test("requires discount access for reads and writes", async () => {
  mocks.permission.mockImplementation(
    (_: unknown, p: string) => p === "admin.access",
  );
  expect(await schedule(1)).toBeNull();
  expect(await changeDiscount(offer())).toBeNull();
  expect(mocks.rpc).not.toHaveBeenCalled();
});
test("reject cross-origin and invalid values before RPC", async () => {
  mocks.origin.mockReturnValueOnce("https://other.invalid");
  expect(await changeDiscount(offer())).toBeNull();
  for (const [k, v] of Object.entries({
    amount: "3.5",
    minimum: "500",
    expires: "2029-12-31T12:00",
    cap: "0",
  })) {
    const f = offer();
    f.set(k, v);
    expect(await changeDiscount(f)).toBe("invalid");
  }
  expect(mocks.rpc).not.toHaveBeenCalled();
});

test("pair and percentage promotion keep percentage in whole points", async () => {
  const f = offer();
  f.set("kind", "percentage");
  f.set("amount", "15");
  f.set("first_slug", "trench");
  expect(await changeDiscount(f)).toBe("invalid");
  f.set("second_slug", "trench");
  expect(await changeDiscount(f)).toBe("invalid");
  f.set("second_slug", "knit");
  f.set("amount", "100");
  expect(await changeDiscount(f)).toBe("invalid");
  f.set("amount", "15");
  expect(await changeDiscount(f)).toBe("ok");
  expect(mocks.rpc).toHaveBeenCalledWith(
    "publish_promotion",
    expect.objectContaining({
      amount: null,
      percent_off: 15,
      minimum: 300000,
      first_slug: "trench",
      second_slug: "knit",
    }),
  );
});
test("delivery threshold in paisa, explicit empty disables", async () => {
  const f = new FormData();
  f.set("op", "delivery");
  f.set("threshold", "15000");
  expect(await changeDiscount(f)).toBe("ok");
  expect(mocks.rpc).toHaveBeenCalledWith("set_delivery_offer", {
    threshold: 1500000,
  });
  f.set("threshold", "");
  expect(await changeDiscount(f)).toBe("ok");
  expect(mocks.rpc).toHaveBeenCalledWith("set_delivery_offer", {
    threshold: null,
  });
});
