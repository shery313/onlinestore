import { expect, test } from "vitest";
import { formatPKR } from "../../src/lib/money";

test("formats prices without rounding away paisa", () => {
  expect(formatPKR(0)).toBe("PKR 0.00");
  expect(formatPKR(120005)).toBe("PKR 1,200.05");
  expect(formatPKR(Number.MAX_SAFE_INTEGER)).toMatch(/\.91$/);
});

test.each([-1, 0.1, NaN, Infinity, 2 ** 53])("rejects %s", (value) => {
  expect(() => formatPKR(value)).toThrow(RangeError);
});
