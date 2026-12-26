import { afterEach, expect, test, vi } from "vitest";
import { NextRequest } from "next/server";
import { proxy } from "../../src/proxy";
import { customerClient } from "../../src/lib/supabase/customer";
import { signIn } from "../../src/modules/identity/sign-in";
import {
  currentCustomer,
  endSession,
} from "../../src/modules/identity/session";

vi.mock("server-only", () => ({}));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const origin = "https://store.example.invalid";
const url = "https://auth.example.invalid";
const user = {
  id: "fixture",
  email: "customer@example.invalid",
  aud: "authenticated",
};

function fixture() {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", url);
  vi.stubEnv(
    "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
    "sb_publishable_synthetic",
  );
  vi.stubEnv("APP_BASE_URL", origin);
  const jar = new Map<string, string>();
  const options: unknown[] = [];
  const client = () =>
    customerClient({
      getAll: () => Array.from(jar, ([name, value]) => ({ name, value })),
      setAll(changes) {
        for (const cookie of changes) {
          options.push(cookie.options);
          if (cookie.options.maxAge === 0) jar.delete(cookie.name);
          else jar.set(cookie.name, cookie.value);
        }
      },
    })!.auth;
  const form = new FormData();
  form.set("email", user.email);
  form.set("password", "synthetic-only");
  return { client, form, jar, options };
}

test("SSR issues protected cookies, verifies identity on a new request and removes the local session", async () => {
  const { client, form, jar, options } = fixture();
  const request = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({
        access_token: "synthetic-access",
        refresh_token: "synthetic-refresh",
        token_type: "bearer",
        expires_in: 3600,
        user,
      }),
    )
    .mockResolvedValueOnce(
      Response.json({ ...user, email: "verified@example.invalid" }),
    )
    .mockResolvedValueOnce(Response.json(user))
    .mockResolvedValueOnce(new Response(null, { status: 204 }));
  vi.stubGlobal("fetch", request);
  expect(await signIn(form, origin, origin, client())).toBe("signed-in");
  expect(jar.size).toBeGreaterThan(0);
  expect(options[0]).toMatchObject({
    httpOnly: true,
    sameSite: "lax",
    secure: true,
    path: "/",
  });
  expect(await currentCustomer(client())).toEqual({
    id: user.id,
    email: "verified@example.invalid",
  });
  expect(await endSession(client(), origin, origin)).toBe(true);
  expect(jar.size).toBe(0);
  expect(await currentCustomer(client())).toBeNull();
  expect(request.mock.calls.map(([input]) => String(input))).toEqual([
    url + "/auth/v1/token?grant_type=password",
    url + "/auth/v1/user",
    url + "/auth/v1/user",
    url + "/auth/v1/logout?scope=local",
  ]);
  for (const [, init] of request.mock.calls)
    expect(init.cache).toBe("no-store");
});

test("SSR refuses invalid credentials without issuing cookies", async () => {
  const { client, form, jar } = fixture();
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValue(
        Response.json({ message: "fixture failure" }, { status: 400 }),
      ),
  );
  expect(await signIn(form, origin, origin, client())).toBe("rejected");
  expect(jar.size).toBe(0);
});

test("missing configuration disables auth", () => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
  expect(customerClient({ getAll: () => [], setAll: () => {} })).toBeNull();
});

test("account proxy rotates expiring cookies for the request and response", async () => {
  const { client, form, jar } = fixture();
  const session = {
    access_token: "fixture-old",
    refresh_token: "fixture-refresh",
    token_type: "bearer",
    expires_in: 1,
    user,
  };
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(Response.json(session))
    .mockResolvedValueOnce(
      Response.json({
        ...session,
        access_token: "fixture-new",
        expires_in: 3600,
      }),
    )
    .mockResolvedValueOnce(Response.json(user));
  vi.stubGlobal("fetch", fetcher);
  expect(await signIn(form, origin, origin, client())).toBe("signed-in");
  const request = new NextRequest(origin + "/account");
  for (const [name, value] of jar) request.cookies.set(name, value);
  const response = await proxy(request);
  expect(String(fetcher.mock.calls[1][0])).toContain(
    "grant_type=refresh_token",
  );
  const cookie = response.cookies.get("store-customer");
  expect(cookie).toMatchObject({
    httpOnly: true,
    secure: true,
    sameSite: "lax",
  });
  expect(cookie?.value).not.toBe(jar.get("store-customer"));
  expect(request.cookies.get("store-customer")?.value).toBe(cookie?.value);
  expect(response.headers.get("cache-control")).toContain("no-store");
});
