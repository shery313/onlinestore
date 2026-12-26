import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { staffLogin } from "../../src/app/admin/actions";
import { hasStaffPermission } from "../../src/modules/identity/staff";
import { sessionClient } from "../../src/lib/supabase/customer";

vi.mock("server-only", () => ({}));
const jar = vi.hoisted(() => ({
  set: vi.fn(),
  getAll: vi.fn(() => [{ name: "store-customer", value: "fixture" }]),
}));
const headers = vi.hoisted(() => vi.fn());
vi.mock("next/headers", () => ({ cookies: async () => jar, headers }));
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error("redirect " + path);
  },
}));

const origin = "https://store.example.invalid";
const fetcher = vi.fn();
const user = {
  id: "fixture",
  email: "staff@example.invalid",
  factors: [{ factor_type: "totp", id: "factor", status: "verified" }],
};
const session = {
  user,
  access_token: "fixture-first",
  refresh_token: "fixture-refresh",
  token_type: "bearer",
  expires_in: 3600,
};
function form() {
  const body = new FormData();
  body.set("email", user.email);
  body.set("password", "synthetic");
  body.set("code", "001234");
  return body;
}
beforeEach(() => {
  vi.clearAllMocks();
  fetcher.mockReset();
  headers.mockReturnValue(new Headers({ origin }));
  vi.stubEnv("APP_BASE_URL", origin);
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://auth.example.invalid");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_fixture");
  vi.stubGlobal("fetch", fetcher);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

function password() {
  fetcher
    .mockResolvedValueOnce(Response.json(session))
    .mockResolvedValueOnce(Response.json(user));
}
function mfa() {
  password();
  fetcher
    .mockResolvedValueOnce(Response.json({ id: "challenge", type: "totp" }))
    .mockResolvedValueOnce(
      Response.json({ ...session, access_token: "fixture-second" }),
    )
    .mockResolvedValueOnce(Response.json(user));
}

test("only the verified staff session gets a separate admin cookie", async () => {
  mfa();
  fetcher.mockResolvedValueOnce(
    Response.json([{ permission: "admin.access" }]),
  );
  await expect(staffLogin(form())).rejects.toThrow("redirect /admin");
  expect(jar.set).toHaveBeenCalledTimes(1);
  expect(jar.set).toHaveBeenCalledWith(
    "store-staff",
    expect.any(String),
    expect.objectContaining({
      path: "/admin",
      httpOnly: true,
      secure: true,
      sameSite: "lax",
    }),
  );
  expect(fetcher.mock.calls[2][0]).toContain("/factors/factor/challenge");
  expect(fetcher.mock.calls[3][0]).toContain("/factors/factor/verify");
  const [url, init] = fetcher.mock.calls[5];
  expect(new URL(url).searchParams.get("permission")).toBe("eq.admin.access");
  expect(new Headers(init.headers).get("authorization")).toBe(
    "Bearer fixture-second",
  );
});
test("wrong OTP never reaches staff data or writes cookies", async () => {
  password();
  fetcher
    .mockResolvedValueOnce(Response.json({ id: "challenge", type: "totp" }))
    .mockResolvedValueOnce(
      Response.json({ message: "invalid" }, { status: 400 }),
    )
    .mockResolvedValueOnce(new Response(null, { status: 204 }));
  await expect(staffLogin(form())).rejects.toThrow("error=rejected");
  expect(jar.set).not.toHaveBeenCalled();
  expect(
    fetcher.mock.calls.every(([url]) => !String(url).includes("/rest/")),
  ).toBe(true);
});
test("MFA without permission is denied", async () => {
  mfa();
  fetcher
    .mockResolvedValueOnce(Response.json([]))
    .mockResolvedValueOnce(new Response(null, { status: 204 }));
  await expect(staffLogin(form())).rejects.toThrow("error=rejected");
  expect(jar.set).not.toHaveBeenCalled();
  expect(fetcher.mock.calls.at(-1)?.[0]).toContain("/logout?scope=local");
});
test("missing enrollment cannot be replaced by client factor or role fields", async () => {
  fetcher
    .mockResolvedValueOnce(Response.json(session))
    .mockResolvedValueOnce(Response.json({ ...user, factors: [] }))
    .mockResolvedValueOnce(new Response(null, { status: 204 }));
  const data = form();
  data.set("factorId", "fixture");
  data.set("role", "admin");
  await expect(staffLogin(data)).rejects.toThrow("error=rejected");
  expect(jar.set).not.toHaveBeenCalled();
});
test("direct actions reject malformed codes and foreign origins before Auth", async () => {
  const data = form();
  data.append("code", "001234");
  await expect(staffLogin(data)).rejects.toThrow("error=rejected");
  headers.mockReturnValue(new Headers({ origin: "https://other.invalid" }));
  await expect(staffLogin(form())).rejects.toThrow("error=rejected");
  expect(fetcher).not.toHaveBeenCalled();
  expect(jar.set).not.toHaveBeenCalled();
});
test("customer cookies alone cannot open the staff area", async () => {
  const client = sessionClient(
    { getAll: jar.getAll, setAll: vi.fn() },
    "staff",
  )!;
  expect(await hasStaffPermission(client.db, "admin.access")).toBe(false);
  expect(fetcher).not.toHaveBeenCalled();
});
