import { beforeEach, expect, test, vi } from "vitest";
import { jobHealth } from "../../src/modules/notifications/health";
import { readDashboard } from "../../src/modules/analytics/dashboard";
vi.mock("server-only", () => ({}));
const mocks = vi.hoisted(() => ({
  session: vi.fn(),
  grant: vi.fn(),
  rpc: vi.fn(),
}));
vi.mock("../../src/lib/supabase/request", () => ({
  requestSession: mocks.session,
}));
vi.mock("../../src/modules/identity/staff", () => ({
  hasStaffPermission: mocks.grant,
}));
const as_of = "2026-12-25T03:00:00+00:00";
const cod = { pending: "9007199254740993", outstanding: "12", mismatches: 1 };
beforeEach(() => {
  vi.resetAllMocks();
  mocks.session.mockResolvedValue({ db: { rpc: mocks.rpc } });
  mocks.grant.mockImplementation((_, p) =>
    ["admin.access", "inventory.read"].includes(p),
  );
});
test("no dashboard RPC for missing sessions or denied staff", async () => {
  mocks.session.mockResolvedValueOnce(null);
  expect(await readDashboard()).toMatchObject({
    approved: false,
    metrics: null,
  });
  mocks.grant.mockResolvedValueOnce(false);
  expect(await readDashboard()).toMatchObject({
    approved: false,
    metrics: null,
  });
  expect(mocks.rpc).not.toHaveBeenCalled();
});
test("empty stock is distinct from missing access", async () => {
  mocks.rpc.mockResolvedValueOnce({
    data: { as_of, stock: { count: 0, items: [] } },
  });
  expect(await readDashboard()).toMatchObject({
    approved: true,
    inventory: true,
    cod: false,
    orders: false,
    metrics: { stock: { count: 0 } },
  });
  mocks.rpc.mockResolvedValueOnce({ data: { as_of } });
  expect(await readDashboard()).toMatchObject({
    approved: true,
    inventory: false,
    cod: false,
    orders: false,
    metrics: { as_of },
  });
});
test("sparse stage counts and exact aggregated paisa", async () => {
  mocks.rpc.mockResolvedValueOnce({
    data: { as_of, stages: { delivered: 2 }, cod },
  });
  expect(await readDashboard()).toMatchObject({
    orders: true,
    cod: true,
    inventory: false,
    metrics: { cod: { pending: 9007199254740993n, outstanding: 12n } },
  });
  expect(mocks.rpc).toHaveBeenCalledWith("operations_dashboard");
});
test.each([
  { cod },
  { stages: { unknown: 4 } },
  { stages: { packed: -1 } },
  { stock: { count: 1, items: [] } },
  { stages: {}, cod: { ...cod, pending: "1.5" } },
])("malformed dashboard fails closed %j", async (fields) => {
  mocks.rpc.mockResolvedValue({ data: { as_of, ...fields } });
  expect(await readDashboard()).toMatchObject({
    metrics: null,
    orders: false,
    cod: false,
    inventory: true,
  });
});
test("reporting outage preserves independently authorized navigation", async () => {
  mocks.rpc.mockResolvedValue({ error: {}, data: { as_of, stages: {}, cod } });
  expect(await readDashboard()).toMatchObject({
    approved: true,
    metrics: null,
    orders: false,
    cod: false,
    inventory: true,
  });
});

test("monitoring requires separate permission and rejects malformed counts", async () => {
  expect(await jobHealth()).toBeNull();
  expect(mocks.rpc).not.toHaveBeenCalled();
  mocks.grant.mockResolvedValue(true);
  const health = {
    pulse: { last_run: null, run_id: null, age_seconds: null, failures: 0 },
    pending: 0,
    active: 0,
    retrying: 0,
    dead: 1,
    quarantined: 1,
    oldest_seconds: 0,
    issues: [
      {
        id: "00000000-0000-4000-8000-000000000011",
        attempts: 0,
        status: "dead",
        code: "invalid_message",
        changed: as_of,
        next_at: null,
      },
    ],
  };
  mocks.rpc
    .mockResolvedValueOnce({ data: health })
    .mockResolvedValueOnce({ data: { ...health, dead: -1 } });
  expect(await jobHealth()).toEqual(health);
  expect(await jobHealth()).toBe("failed");
});
