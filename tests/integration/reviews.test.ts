import { beforeEach, expect, test, vi } from "vitest";
import {
  sendReview,
  moderate,
  reviewQueue,
} from "../../src/modules/reviews/service";
const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  current: vi.fn(),
  permission: vi.fn(),
  origin: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: () => ({ get: mocks.origin }) }));
vi.mock("../../src/modules/identity/session", () => ({
  currentCustomer: mocks.current,
}));
vi.mock("../../src/modules/identity/staff", () => ({
  hasStaffPermission: mocks.permission,
}));
vi.mock("../../src/lib/supabase/request", () => {
  const client = () => ({
    auth: {},
    appOrigin: "https://store.invalid",
    db: { rpc: mocks.rpc },
  });
  return { requestCustomer: client, requestSession: client };
});
function form(fields: Record<string, string>) {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
}
const review = {
  op: "submit",
  item: "sample",
  stars: "5",
  comment_text: "Soft   and comfortable",
};
const decision = {
  op: "approved",
  review_key: "00000000-0000-4000-8000-000000000001",
  expected: "pending",
};
beforeEach(() => {
  vi.resetAllMocks();
  mocks.origin.mockReturnValue("https://store.invalid");
  mocks.permission.mockResolvedValue(true);
  mocks.current.mockResolvedValue({ id: "user" });
});
test("restricts fields and normalizes review whitespace", async () => {
  mocks.rpc.mockResolvedValue({ data: "submitted" });
  expect(
    await sendReview(
      form({ ...review, status: "approved", customer_id: "another" }),
    ),
  ).toBe("submitted");
  expect(mocks.rpc).toHaveBeenCalledWith("customer_review", {
    ...review,
    stars: 5,
    comment_text: "Soft and comfortable",
  });
});
test("review writes require an authenticated customer and same origin", async () => {
  mocks.current.mockResolvedValueOnce(null);
  expect(await sendReview(form(review))).toBe("denied");
  mocks.origin.mockReturnValue("https://other.invalid");
  expect(await sendReview(form(review))).toBe("denied");
  expect(await moderate(form(decision))).toBeNull();
  expect(mocks.rpc).not.toHaveBeenCalled();
});
test("reject invalid ratings and reports before RPC", async () => {
  expect(await sendReview(form({ ...review, stars: "6" }))).toBe("invalid");
  expect(
    await sendReview(form({ op: "report", item: "sample", review_key: "bad" })),
  ).toBe("invalid");
  expect(mocks.rpc).not.toHaveBeenCalled();
});
test("moderation checks independent grants on reads and writes", async () => {
  mocks.permission.mockImplementation(
    (_: unknown, key: string) => key === "admin.access",
  );
  expect(await reviewQueue()).toBeNull();
  expect(await moderate(form(decision))).toBeNull();
  expect(mocks.rpc).not.toHaveBeenCalled();
});
test("a stale decision is never reported as approved", async () => {
  mocks.rpc.mockResolvedValue({ data: "stale" });
  expect(await moderate(form(decision))).toBe("stale");
  expect(mocks.rpc).toHaveBeenCalledWith("moderate_reviews", decision);
});
