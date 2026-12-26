import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
  inventoryHistory,
  adjustInventory,
} from "../../src/modules/inventory/adjustments";
import { readInventory } from "../../src/modules/inventory/read";
import { sessionClient } from "../../src/lib/supabase/customer";

const origin = vi.hoisted(() => vi.fn());
vi.mock("next/headers", () => ({ headers: origin }));
vi.mock("server-only", () => ({}));
const session = vi.hoisted(() => vi.fn());
vi.mock("../../src/lib/supabase/request", () => ({ requestSession: session }));
const request = vi.fn();
const row = {
  variant_id: "00000000-0000-4000-8000-000000000001",
  product_variants: { sku: "TEST" },
  on_hand_qty: 8,
  reserved_qty: 3,
  available_qty: 5,
  low_stock_threshold: null,
};
beforeEach(() => {
  vi.resetAllMocks();
  origin.mockResolvedValue(
    new Headers({ origin: "https://store.example.invalid" }),
  );
  vi.stubEnv("APP_BASE_URL", "https://store.example.invalid");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://auth.example.invalid");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_fixture");
  vi.stubGlobal("fetch", request);
  const client = sessionClient(
    { getAll: () => [], setAll: () => {} },
    "staff",
  )!;
  vi.spyOn(client.auth, "getUser").mockResolvedValue({
    data: {
      user: {
        id: "fixture",
        aud: "authenticated",
        app_metadata: {},
        user_metadata: {},
        created_at: "",
      },
    },
    error: null,
  });
  session.mockResolvedValue(client);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
function permissions() {
  request
    .mockResolvedValueOnce(Response.json([{ permission: "admin.access" }]))
    .mockResolvedValueOnce(Response.json([{ permission: "inventory.read" }]));
}
test("missing staff sessions and portal-only grants do not fetch stock", async () => {
  session.mockResolvedValueOnce(null);
  expect(await readInventory("1")).toBeNull();
  expect(request).not.toHaveBeenCalled();
  request
    .mockResolvedValueOnce(Response.json([{ permission: "admin.access" }]))
    .mockResolvedValueOnce(Response.json([]));
  expect(await readInventory("1")).toBeNull();
  expect(request).toHaveBeenCalledTimes(2);
});
test("staff inventory uses bounded pages and private requests", async () => {
  permissions();
  request.mockResolvedValueOnce(Response.json(Array(21).fill(row)));
  const result = await readInventory("2");
  expect(result).toMatchObject({ page: 2, more: true, failed: false });
  if (result && !result.failed) expect(result.rows).toHaveLength(20);
  const [url, options] = request.mock.calls[2];
  expect(new URL(url).searchParams.get("offset")).toBe("20");
  expect(new URL(url).searchParams.get("limit")).toBe("21");
  expect(options.cache).toBe("no-store");
});
test("invalid quantities are never presented as sellable stock", async () => {
  permissions();
  request.mockResolvedValueOnce(Response.json([{ ...row, available_qty: 8 }]));
  expect(await readInventory("-1")).toEqual({ failed: true });
});

function adjustment() {
  const form = new FormData();
  for (const [key, value] of Object.entries({
    item: row.variant_id,
    request_key: "00000000-0000-4000-8000-000000000002",
    expected_version: "9007199254740993",
    operation: "correction",
    units: "-2",
    note: "  Cycle count  ",
    actor_id: "untrusted",
    on_hand: "99",
  }))
    form.set(key, value);
  return form;
}
function writer() {
  permissions();
  request.mockResolvedValueOnce(
    Response.json([{ permission: "inventory.adjust" }]),
  );
}
test("cross-origin and reader-only requests cannot adjust", async () => {
  origin.mockResolvedValueOnce(
    new Headers({ origin: "https://other.invalid" }),
  );
  expect(await adjustInventory(adjustment())).toBeNull();
  expect(request).not.toHaveBeenCalled();
  permissions();
  request.mockResolvedValueOnce(Response.json([]));
  expect(await adjustInventory(adjustment())).toBeNull();
  expect(request).toHaveBeenCalledTimes(3);
});
test.each([
  ["receipt", "-1"],
  ["threshold", "-1"],
  ["correction", "0"],
  ["receipt", "1.5"],
  ["threshold", "2147483648"],
  ["dispatch", "2"],
])("invalid %s %s rejected before RPC", async (op, units) => {
  writer();
  const form = adjustment();
  form.set("operation", op);
  form.set("units", units);
  expect(await adjustInventory(form)).toMatchObject({ result: "invalid" });
  expect(request).toHaveBeenCalledTimes(3);
});
test("corrections preserve exact versions and ignore forged balances and actors", async () => {
  writer();
  request.mockResolvedValueOnce(Response.json("stale"));
  expect(await adjustInventory(adjustment())).toEqual({
    item: row.variant_id,
    result: "stale",
  });
  const [url, options] = request.mock.calls[3];
  expect(url).toContain("/rpc/adjust_inventory");
  expect(JSON.parse(options.body)).toEqual({
    item: row.variant_id,
    request_key: "00000000-0000-4000-8000-000000000002",
    expected_version: "9007199254740993",
    operation: "correction",
    units: -2,
    note: "Cycle count",
  });
});
test("history keeps read-only access and validates balances", async () => {
  const snapshot = {
    sku: "TEST",
    version: "2",
    on_hand: 5,
    reserved: 2,
    threshold: 3,
    entries: [],
  };
  permissions();
  request
    .mockResolvedValueOnce(Response.json(snapshot))
    .mockResolvedValueOnce(Response.json([]));
  expect(
    await inventoryHistory({ variant: row.variant_id, page: "2" }),
  ).toMatchObject({ canAdjust: false, page: 2, threshold: 3 });
  permissions();
  request.mockResolvedValueOnce(Response.json({ ...snapshot, reserved: 6 }));
  expect(await inventoryHistory({ variant: row.variant_id })).toBe("failed");
});

test.each(["bad", "9223372036854775808"])(
  "reject invalid snapshot version %s",
  async (value) => {
    writer();
    const form = adjustment();
    form.set("expected_version", value);
    expect(await adjustInventory(form)).toMatchObject({ result: "invalid" });
    expect(request).toHaveBeenCalledTimes(3);
  },
);
