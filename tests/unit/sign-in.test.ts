import { expect, test, vi } from "vitest";
import { createSignIn } from "../../src/modules/identity/sign-in";

const origin = "https://store.example.invalid";
function setup() {
  const form = new FormData();
  form.set("email", "user@example.invalid");
  form.set("password", "synthetic");
  const auth = { signInWithPassword: vi.fn() };
  return { form, auth, login: createSignIn() };
}

test("rejects missing or foreign origins and invalid forms before calling Auth", async () => {
  const { form, auth, login } = setup();
  for (const other of [null, "https://store.example.invalid.evil.invalid"]) {
    expect(await login(form, other, origin, auth)).toBe("rejected");
  }
  expect(await login(new FormData(), origin, origin, auth)).toBe("invalid");
  expect(auth.signInWithPassword).not.toHaveBeenCalled();
});
test("only forwards credentials and returns no session data", async () => {
  const { form, auth, login } = setup();
  form.set("role", "admin");
  auth.signInWithPassword.mockResolvedValue({
    data: { user: { id: "fixture" }, session: {} },
    error: null,
  });
  expect(await login(form, origin, origin, auth)).toBe("signed-in");
  expect(auth.signInWithPassword).toHaveBeenCalledWith({
    email: "user@example.invalid",
    password: "synthetic",
  });
});
test("keeps provider errors private and limits repeated attempts", async () => {
  const { form, auth, login } = setup();
  auth.signInWithPassword
    .mockRejectedValueOnce(new Error("internal"))
    .mockResolvedValueOnce({
      data: { session: null, user: { id: "fixture" } },
      error: null,
    })
    .mockResolvedValue({ data: {}, error: { message: "sensitive" } });
  expect(await login(form, origin, origin, auth)).toBe("unavailable");
  for (let i = 0; i < 4; i++)
    expect(await login(form, origin, origin, auth)).toBe("rejected");
  expect(await login(form, origin, origin, auth)).toBe("limited");
  expect(auth.signInWithPassword).toHaveBeenCalledTimes(5);
});
