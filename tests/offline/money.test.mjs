import assert from "node:assert/strict";
import test from "node:test";
import { formatPKR } from "../../src/lib/money.ts";

test("PKR text preserves every paisa across thousands and safe integer limits", () => {
  for (const base of [0, 99900, 99999900, Number.MAX_SAFE_INTEGER - 99]) {
    for (let offset = 0; offset < 100; offset++) {
      const amount = base + offset;
      const text = formatPKR(amount);
      assert.match(text, /^PKR [\d,]+\.\d{2}$/);
      assert.equal(BigInt(text.replace(/\D/g, "")), BigInt(amount));
    }
  }
});

test("invalid prices fail without coercion", () => {
  for (const value of [
    "100",
    null,
    undefined,
    -1,
    0.1,
    Infinity,
    NaN,
    2 ** 53,
  ]) {
    assert.throws(() => formatPKR(value), RangeError);
  }
});
