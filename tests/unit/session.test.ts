import { expect, test, vi } from "vitest";
import {
  currentCustomer,
  endSession,
} from "../../src/modules/identity/session";

const origin = "https://store.example.invalid";
const user = {
  id: "test-user",
  email: "fixture@example.invalid",
  user_metadata: { role: "admin" },
};
test("a verified user only contributes identity and email", async () => {
  const auth = {
    getUser: vi.fn().mockResolvedValue({ data: { user }, error: null }),
  };
  expect(await currentCustomer(auth)).toEqual({
    id: user.id,
    email: user.email,
  });
});
test("unverified, anonymous and unreachable sessions are denied", async () => {
  const auth = { getUser: vi.fn() };
  for (const result of [
    { data: { user: null } },
    { data: { user }, error: { code: "expired" } },
    { data: { user: { ...user, is_anonymous: true } } },
  ]) {
    auth.getUser.mockResolvedValueOnce(result);
    expect(await currentCustomer(auth)).toBeNull();
  }
  auth.getUser.mockRejectedValueOnce(new Error("internal"));
  expect(await currentCustomer(auth)).toBeNull();
});
test("sign out checks origin and user and revokes only the local session", async () => {
  const auth = { getUser: vi.fn(), signOut: vi.fn() };
  expect(await endSession(auth, null, origin)).toBe(false);
  expect(auth.getUser).not.toHaveBeenCalled();
  auth.getUser.mockResolvedValueOnce({ data: { user: null } });
  expect(await endSession(auth, origin, origin)).toBe(false);
  expect(auth.signOut).not.toHaveBeenCalled();
  auth.getUser.mockResolvedValue({ data: { user }, error: null });
  auth.signOut
    .mockResolvedValueOnce({ error: null })
    .mockResolvedValueOnce({ error: "failure" });
  expect(await endSession(auth, origin, origin)).toBe(true);
  expect(auth.signOut).toHaveBeenCalledWith({ scope: "local" });
  expect(await endSession(auth, origin, origin)).toBe(false);
});
