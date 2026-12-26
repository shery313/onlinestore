import { beforeEach, expect, test, vi } from "vitest";
import {
  inspectReturn,
  readInspection,
} from "../../src/modules/orders/returns";
import { fulfill, staffOrders } from "../../src/modules/orders/fulfillment";
vi.mock("server-only", () => ({}));
const mocks = vi.hoisted(() => ({
  session: vi.fn(),
  grant: vi.fn(),
  headers: vi.fn(),
  rpc: vi.fn(),
}));
vi.mock("../../src/lib/supabase/request", () => ({
  requestSession: mocks.session,
}));
vi.mock("../../src/modules/identity/staff", () => ({
  hasStaffPermission: mocks.grant,
}));
vi.mock("next/headers", () => ({ headers: mocks.headers }));
const ref = "ABCDEF1234567890";
function dispatch() {
  const form = new FormData();
  for (const [key, value] of Object.entries({
    ref,
    expected: "packed",
    target: "shipped",
    carrier: "Test",
    tracking: "Test",
    link: "https://example.invalid/track",
    note: "Fixture",
    price: "1",
  }))
    form.set(key, value);
  return form;
}
beforeEach(() => {
  vi.resetAllMocks();
  const origin = "https://store.example.invalid";
  mocks.session.mockResolvedValue({
    appOrigin: origin,
    db: { rpc: mocks.rpc },
  });
  mocks.headers.mockResolvedValue(new Headers({ origin }));
  mocks.grant.mockResolvedValue(true);
});
test("no list or transition without permission", async () => {
  mocks.grant.mockResolvedValue(false);
  expect(await staffOrders({})).toBeNull();
  expect(await fulfill(dispatch())).toBeNull();
  expect(mocks.rpc).not.toHaveBeenCalled();
});
test("origin and grants checked independently", async () => {
  mocks.headers.mockResolvedValueOnce(new Headers());
  expect(await fulfill(dispatch())).toBeNull();
  mocks.grant.mockImplementation((_, p) => p !== "orders.fulfill");
  expect(await fulfill(dispatch())).toBeNull();
  expect(mocks.rpc).not.toHaveBeenCalled();
});
test("unsafe links and skipped states rejected", async () => {
  const f = dispatch();
  f.set("link", "javascript:bad");
  expect(await fulfill(f)).toMatchObject({ error: true });
  const g = dispatch();
  g.set("expected", "confirmed");
  expect(await fulfill(g)).toMatchObject({ error: true });
  expect(mocks.rpc).not.toHaveBeenCalled();
});
test("dispatch passes only validated fields and detects stale status", async () => {
  mocks.rpc.mockResolvedValue({ data: "stale" });
  expect(await fulfill(dispatch())).toEqual({ ref, error: true });
  expect(mocks.rpc.mock.calls[0][1]).not.toHaveProperty("price");
});
test("bounded filtered pages", async () => {
  mocks.rpc.mockResolvedValue({ data: [] });
  expect(await staffOrders({ state: "packed", page: "2" })).toMatchObject({
    rows: [],
    more: false,
  });
  expect(mocks.rpc).toHaveBeenCalledWith("staff_orders", {
    ref: null,
    state_filter: "packed",
    page_no: 2,
  });
});

function inspection() {
  const form = new FormData();
  form.set("ref", ref);
  form.set("received", "yes");
  form.set("note", "  Box damaged  ");
  form.set("accept:A", "0");
  form.set("accept:B", "2");
  form.set("stock", "100");
  return form;
}
test("standard status changes cannot complete an inspection", async () => {
  const form = dispatch();
  form.set("expected", "return_to_origin");
  form.set("target", "returned");
  expect(await fulfill(form)).toMatchObject({ error: true });
  expect(mocks.rpc).not.toHaveBeenCalled();
});
test("inspection requires a matching origin and stock authority", async () => {
  mocks.headers.mockResolvedValueOnce(new Headers());
  expect(await inspectReturn(inspection())).toBeNull();
  mocks.grant.mockImplementation((_, p) => p !== "inventory.restore");
  expect(await inspectReturn(inspection())).toBeNull();
  expect(mocks.rpc).not.toHaveBeenCalled();
  mocks.rpc.mockResolvedValue({ data: null });
  expect(await readInspection(ref)).toBe("restricted");
});
test("reject duplicate SKUs, missing confirmation and fractional units", async () => {
  const duplicate = inspection();
  duplicate.append("accept:A", "1");
  const missing = inspection();
  missing.delete("received");
  const fraction = inspection();
  fraction.set("accept:A", "1.1");
  for (const form of [duplicate, missing, fraction])
    expect(await inspectReturn(form)).toMatchObject({ error: true });
  expect(mocks.rpc).not.toHaveBeenCalled();
});
test("explicit disposition for each SKU and stale response", async () => {
  mocks.rpc
    .mockResolvedValueOnce({ data: "ok" })
    .mockResolvedValueOnce({ data: "stale" });
  expect(await inspectReturn(inspection())).toEqual({ ref, error: false });
  expect(mocks.rpc).toHaveBeenCalledWith("inspect_return", {
    ref,
    received: true,
    quantities: { A: 0, B: 2 },
    reason_note: "Box damaged",
  });
  expect(await inspectReturn(inspection())).toEqual({ ref, error: true });
});
test("unavailable evidence cannot open a new form", async () => {
  mocks.rpc
    .mockResolvedValueOnce({ data: null, error: {} })
    .mockResolvedValueOnce({ data: { accepted: { A: -1 } } });
  expect(await readInspection(ref)).toBe("failed");
  expect(await readInspection(ref)).toBe("failed");
});
