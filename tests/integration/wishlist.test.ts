import { test, expect, vi, beforeEach } from "vitest";
import { preferences } from "../../src/modules/catalog/wishlist";
vi.mock("server-only", () => ({}));
const mocks = vi.hoisted(() => ({
  jar: vi.fn(),
  headers: vi.fn(),
  client: vi.fn(),
}));
vi.mock("next/headers", () => ({ cookies: mocks.jar, headers: mocks.headers }));
vi.mock("../../src/lib/supabase/request", () => ({
  requestCustomer: mocks.client,
}));
const id = "00000000-0000-4000-8000-000000000001";
const origin = "https://store.example.invalid";
const getUser = vi.fn(),
  insert = vi.fn(),
  remove = vi.fn(),
  limit = vi.fn();
const query = {
  select: () => query,
  order: () => query,
  limit,
  insert,
  eq: () => query,
  single: () => ({ data: { id } }),
  delete: () => ({ eq: remove }),
};
const db = { from: vi.fn(() => query) };
const saved = { variant_id: id, slot: 1, product_variants: { sku: "TEST" } };
beforeEach(() => {
  vi.clearAllMocks();
  mocks.jar.mockResolvedValue({ getAll: () => [{ name: "store-customer.0" }] });
  mocks.headers.mockResolvedValue(new Headers({ origin }));
  mocks.client.mockResolvedValue({ db, appOrigin: origin, auth: { getUser } });
  getUser.mockResolvedValue({
    data: { user: { id, email: "sample@example.invalid" } },
  });
  limit.mockResolvedValue({ data: [] });
  insert.mockResolvedValue({ error: null });
  remove.mockResolvedValue({ error: null });
});
test("guest never receives an account list", async () => {
  mocks.jar.mockResolvedValue({ getAll: () => [] });
  expect(await preferences()).toEqual({ scope: "guest", items: [] });
  expect(await preferences({ op: "save", sku: "TEST" }, "guest")).toBeNull();
  expect(mocks.client).not.toHaveBeenCalled();
});
test("verified session, matching origin and current account scope required", async () => {
  getUser.mockResolvedValueOnce({ data: { user: null } });
  expect(await preferences()).toBeNull();
  expect(
    await preferences({ op: "save", sku: "TEST" }, "different-account"),
  ).toBeNull();
  mocks.headers.mockResolvedValue(
    new Headers({ origin: "https://other.invalid" }),
  );
  expect(await preferences({ op: "save", sku: "TEST" }, "ignored")).toBeNull();
  expect(db.from).not.toHaveBeenCalled();
});
test("save resolves public SKU and rereads private rows, repeated save is idempotent", async () => {
  const scope = (await preferences())!.scope;
  limit
    .mockResolvedValueOnce({ data: [] })
    .mockResolvedValue({ data: [saved] });
  const command = { op: "save", sku: "TEST", customer_id: "forged" };
  expect((await preferences(command, scope))?.items).toEqual([
    { id, sku: "TEST" },
  ]);
  await preferences(command, scope);
  expect(insert).toHaveBeenCalledExactlyOnceWith({ variant_id: id, slot: 1 });
});
test("unavailable variants can be removed by their original variant id", async () => {
  limit.mockResolvedValue({ data: [{ ...saved, product_variants: null }] });
  const account = await preferences();
  expect(account?.items).toEqual([{ id, sku: null }]);
  limit
    .mockResolvedValueOnce({ data: [saved] })
    .mockResolvedValue({ data: [] });
  expect(
    (await preferences({ op: "remove", id }, account?.scope))?.items,
  ).toEqual([]);
  expect(remove).toHaveBeenCalledWith("variant_id", id);
});
test("failed write does not confirm the save", async () => {
  const scope = (await preferences())!.scope;
  insert.mockResolvedValueOnce({ error: { code: "23505" } });
  expect(await preferences({ op: "save", sku: "TEST" }, scope)).toBeNull();
});
