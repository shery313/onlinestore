import { beforeEach, expect, test, vi } from "vitest";
import { codReport, recordCod } from "../../src/modules/orders/cod";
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

function form(amount = "123.09") {
  return formDataFromFields({
    ref,
    step: "collected_by_courier",
    amount,
    evidence: " TEST ",
    total: "99",
  });
}
function formDataFromFields(fields: Record<string, string>) {
  const input = new FormData();
  for (const [name, value] of Object.entries(fields)) input.set(name, value);
  return input;
}
test("paisa conversion and server-owned totals", async () => {
  mocks.rpc.mockResolvedValue({ data: "mismatch" });
  expect(await recordCod(form())).toEqual({ ref, result: "mismatch" });
  expect(mocks.rpc).toHaveBeenCalledWith("record_cod", {
    ref,
    step_name: "collected_by_courier",
    reported: 12309,
    evidence: "TEST",
  });
});
test.each(["0.001", "-1", "1e3", "90071992547409.92"])(
  "reject %s",
  async (amount) => {
    expect(await recordCod(form(amount))).toMatchObject({ result: "invalid" });
    expect(mocks.rpc).not.toHaveBeenCalled();
  },
);
test("reject cross-origin and missing COD permission", async () => {
  mocks.headers.mockResolvedValueOnce(new Headers());
  expect(await recordCod(form())).toBeNull();
  mocks.grant.mockImplementation((_, p) => !p.startsWith("cod."));
  expect(await codReport({})).toBeNull();
  expect(await recordCod(form())).toBeNull();
  expect(mocks.rpc).not.toHaveBeenCalled();
});
test("read-only totals retain precision and invalid reports fail visibly", async () => {
  mocks.grant.mockImplementation((_, p) => p !== "cod.reconcile");
  mocks.rpc
    .mockResolvedValueOnce({
      data: {
        rows: [],
        pending: "9007199254740993",
        collected: "0",
        outstanding: "0",
        remitted: "0",
      },
    })
    .mockResolvedValue({ data: {} });
  expect(await codReport({})).toMatchObject({
    pending: 9007199254740993n,
    canWrite: false,
  });
  expect(await codReport({})).toBe("failed");
  expect(await recordCod(form())).toBeNull();
});
