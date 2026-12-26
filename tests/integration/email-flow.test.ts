import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { submitEmail } from "../../src/app/login/email-actions";
import { createEmailFlow } from "../../src/modules/identity/email-flow";

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ origin: "https://store.example.invalid" }),
}));
const user = { id: "fixture", email: "test@example.invalid" };
const session = {
  user,
  access_token: "synthetic-access",
  refresh_token: "synthetic-refresh",
  expires_in: 3600,
  token_type: "bearer",
};
const origin = "https://store.example.invalid";
const request = vi.fn();
function form(stage: string) {
  const data = new FormData();
  data.set("stage", stage);
  data.set("email", user.email);
  data.set("password", "synthetic password");
  data.set("code", "001234");
  return data;
}
beforeEach(() => {
  request.mockReset();
  vi.stubEnv("APP_BASE_URL", origin);
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://auth.example.invalid");
  vi.stubEnv(
    "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
    "sb_publishable_synthetic",
  );
  vi.stubEnv("CUSTOMER_EMAIL_CODES", "enabled");
  vi.stubGlobal("fetch", request);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

test("registration and duplicate registration present the same response", async () => {
  request
    .mockResolvedValueOnce(Response.json(user))
    .mockResolvedValueOnce(
      Response.json({ message: "already exists" }, { status: 422 }),
    );
  for (let i = 0; i < 2; i++)
    expect(await submitEmail("register", null, form("request"))).toBe("sent");
  expect(request.mock.calls[0][0]).toContain("/signup");
});
test("registration confirmation discards its temporary session", async () => {
  request
    .mockResolvedValueOnce(Response.json(session))
    .mockResolvedValueOnce(new Response(null, { status: 204 }));
  expect(await submitEmail("register", null, form("verify"))).toBe("confirmed");
  expect(JSON.parse(request.mock.calls[0][1].body)).toMatchObject({
    type: "signup",
    token: "001234",
  });
  expect(request.mock.calls[1][0]).toContain("/logout?scope=local");
});
test("recovery request only sends the email to the recovery endpoint", async () => {
  request.mockResolvedValueOnce(Response.json({}));
  expect(await submitEmail("recover", null, form("request"))).toBe("sent");
  expect(request.mock.calls[0][0]).toContain("/recover");
  const body = JSON.parse(request.mock.calls[0][1].body);
  expect(body.email).toBe(user.email);
  expect(body.password).toBeUndefined();
});
test("password change requires recovery verification and requests global revocation", async () => {
  request
    .mockResolvedValueOnce(Response.json(session))
    .mockResolvedValueOnce(Response.json(user))
    .mockResolvedValueOnce(new Response(null, { status: 204 }));
  expect(await submitEmail("recover", null, form("verify"))).toBe("changed");
  expect(JSON.parse(request.mock.calls[0][1].body).type).toBe("recovery");
  expect(request.mock.calls[1][1].method).toBe("PUT");
  expect(request.mock.calls[2][0]).toContain("/logout?scope=global");
});
test("a successful update with failed session revocation shows a warning", async () => {
  request
    .mockResolvedValueOnce(Response.json(session))
    .mockResolvedValueOnce(Response.json(user))
    .mockResolvedValueOnce(
      Response.json({ message: "failure" }, { status: 400 }),
    );
  expect(await submitEmail("recover", null, form("verify"))).toBe(
    "revocationFailed",
  );
});
test("expired codes never reach password update", async () => {
  request.mockResolvedValueOnce(
    Response.json({ message: "expired" }, { status: 403 }),
  );
  expect(await submitEmail("recover", null, form("verify"))).toBe("badCode");
  expect(request).toHaveBeenCalledTimes(1);
});
test("disabled delivery, duplicate email and short password never reach Auth", async () => {
  const data = form("verify");
  data.set("password", "no");
  expect(await submitEmail("recover", null, data)).toBe("badPassword");
  data.append("email", "other@example.invalid");
  expect(await submitEmail("register", null, data)).toBe("badEmail");
  vi.stubEnv("CUSTOMER_EMAIL_CODES", "disabled");
  expect(await submitEmail("register", null, form("request"))).toBe("blocked");
  expect(request).not.toHaveBeenCalled();
});
test("wrong origin and repeated guesses are rejected locally", async () => {
  const submit = createEmailFlow();
  const auth = {
    verifyOtp: vi.fn().mockResolvedValue({ error: {} }),
    signUp: vi.fn(),
    resetPasswordForEmail: vi.fn(),
    updateUser: vi.fn(),
    signOut: vi.fn(),
  };
  expect(await submit("recover", form("verify"), null, origin, auth)).toBe(
    "blocked",
  );
  for (let i = 0; i < 5; i++)
    expect(await submit("recover", form("verify"), origin, origin, auth)).toBe(
      "badCode",
    );
  expect(await submit("recover", form("verify"), origin, origin, auth)).toBe(
    "limited",
  );
  expect(auth.verifyOtp).toHaveBeenCalledTimes(5);
});
