import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { customerClient } from "../../src/lib/supabase/customer";
import { customerRecords } from "../../src/modules/customers/repository";
import { saveDetails } from "../../src/app/account/actions";

vi.mock("server-only", () => ({}));
const mocks = vi.hoisted(() => ({
  requestCustomer: vi.fn(),
  headers: vi.fn(),
  revalidate: vi.fn(),
}));
vi.mock("@/lib/supabase/request", () => ({
  requestCustomer: mocks.requestCustomer,
}));
vi.mock("next/headers", () => ({ headers: mocks.headers }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidate }));

const owner = "00000000-0000-4000-8000-000000000001";
const id = "00000000-0000-4000-8000-000000000002";
const version = "2026-12-25T12:30:01.123456+00:00";
const address = {
  kind: "address" as const,
  id,
  version,
  recipient_name: "Fixture",
  city: "City",
  region: "Region",
  address_line: "Synthetic",
  phone: "0000000",
};
const origin = "https://store.example.invalid";
const request = vi.fn();
const getUser = vi.fn();
function setup() {
  const client = customerClient({ getAll: () => [], setAll: () => {} })!;
  mocks.requestCustomer.mockResolvedValue({ ...client, auth: { getUser } });
  return customerRecords(client.db, owner);
}
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("APP_BASE_URL", origin);
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://auth.example.invalid");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_fixture");
  vi.stubGlobal("fetch", request);
  mocks.headers.mockResolvedValue(new Headers({ origin }));
  getUser.mockResolvedValue({
    data: { user: { id: owner, email: "test@example.invalid" } },
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

test("read queries use verified owner, narrow projections and bounded deterministic pages", async () => {
  const records = setup();
  request
    .mockResolvedValueOnce(Response.json([]))
    .mockResolvedValueOnce(Response.json(Array(6).fill(address)));
  expect((await records.profile()).data).toBeNull();
  const page = await records.addresses(2);
  expect(page.rows).toHaveLength(5);
  expect(page.more).toBe(true);
  expect(new URL(request.mock.calls[0][0]).searchParams.get("id")).toBe(
    "eq." + owner,
  );
  const query = new URL(request.mock.calls[1][0]).searchParams;
  expect(query.get("customer_id")).toBe("eq." + owner);
  expect(query.get("order")).toBe("created_at.desc,id.asc");
  expect(query.get("limit")).toBe("6");
  expect(query.get("offset")).toBe("5");
  expect(query.get("select")).not.toContain("*");
});
test("an inaccessible or stale address cannot produce a successful save", async () => {
  setup();
  const form = new FormData();
  for (const [key, value] of Object.entries(address)) form.set(key, value);
  request.mockResolvedValueOnce(Response.json([]));
  expect(await saveDetails(null, form)).toEqual({ message: "stale" });
  expect(getUser).toHaveBeenCalledOnce();
  const [url, init] = request.mock.calls[0];
  expect(init.method).toBe("PATCH");
  const query = new URL(url).searchParams;
  expect(query.get("customer_id")).toBe("eq." + owner);
  expect(query.get("id")).toBe("eq." + id);
  expect(query.get("updated_at")).toBe("eq." + version);
  expect(mocks.revalidate).not.toHaveBeenCalled();
});
test("inserts use DB ownership defaults and omit identifiers", async () => {
  const records = setup();
  request.mockImplementation(async () => Response.json([{ id }]));
  expect(await records.save({ ...address, id: "", version: "" })).toBe("saved");
  expect(
    await records.save({
      kind: "profile",
      display_name: "Test",
      phone: null,
      version: "",
    }),
  ).toBe("saved");
  for (const [, init] of request.mock.calls) {
    expect(init.method).toBe("POST");
    const fields = Object.keys(JSON.parse(init.body));
    for (const key of ["id", "customer_id", "kind", "version", "updated_at"])
      expect(fields).not.toContain(key);
  }
});
test("profile update filters on verified owner and revision and hides provider messages", async () => {
  const records = setup();
  request.mockResolvedValueOnce(
    Response.json({ code: "42501", message: "private" }, { status: 403 }),
  );
  expect(
    await records.save({
      kind: "profile",
      display_name: "Test",
      phone: null,
      version,
    }),
  ).toBe("saveFailed");
  const query = new URL(request.mock.calls[0][0]).searchParams;
  expect(query.get("id")).toBe("eq." + owner);
  expect(query.get("updated_at")).toBe("eq." + version);
});
test("missing sessions and foreign origins cannot write", async () => {
  setup();
  const form = new FormData();
  for (const [key, value] of Object.entries(address)) form.set(key, value);
  getUser.mockResolvedValueOnce({ data: { user: null } });
  await expect(saveDetails(null, form)).rejects.toThrow("NEXT_REDIRECT");
  mocks.headers.mockResolvedValueOnce(
    new Headers({ origin: "https://other.invalid" }),
  );
  expect(await saveDetails(null, form)).toEqual({ message: "saveFailed" });
  expect(request).not.toHaveBeenCalled();
});
