import { expect, test } from "vitest";
import { loginInput, loginLimiter } from "../../src/modules/identity/login";

test("trims email only and rejects duplicate credentials", () => {
  const form = new FormData();
  expect(loginInput(form)).toBeNull();
  form.set("email", " user@example.invalid ");
  form.set("password", " a ");
  expect(loginInput(form)).toEqual({
    email: "user@example.invalid",
    password: " a ",
  });
  form.append("email", "second@example.invalid");
  expect(loginInput(form)).toBeNull();
});
test("rejects oversized, invalid and empty values", () => {
  const form = new FormData();
  form.set("email", "invalid");
  form.set("password", "x");
  expect(loginInput(form)).toBeNull();
  form.set("email", "user@example.invalid");
  for (const password of ["", "x".repeat(1025)]) {
    form.set("password", password);
    expect(loginInput(form)).toBeNull();
  }
});
test("bounds attempts across case variants, expires and caps distinct addresses", () => {
  const allow = loginLimiter();
  for (let i = 0; i < 5; i++) expect(allow("a@example.invalid", 0)).toBe(true);
  expect(allow("A@example.invalid", 59999)).toBe(false);
  for (let i = 0; i < 55; i++)
    expect(allow(i + "@example.invalid", 59999)).toBe(true);
  expect(allow("other@example.invalid", 59999)).toBe(false);
  expect(allow("a@example.invalid", 60000)).toBe(true);
});
