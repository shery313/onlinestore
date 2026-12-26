import test from "node:test";
import assert from "node:assert/strict";
import { verifyTap } from "../database/tap.mjs";

const output = (...lines) => lines.map((value) => ({ rows: [{ value }] }));
test("accepts only a complete numbered pgTAP run", () => {
  assert.equal(verifyTap(output("1..2", "ok 1 - A", "ok 2 - B")), 2);
  for (const lines of [
    [],
    ["1..0"],
    ["1..1"],
    ["1..2", "ok 1 - partial"],
    ["1..1", "not ok 1 - denied"],
    ["1..1", "ok 1 - x # SKIP"],
    ["1..1", "ok 1 - x # TODO"],
    ["1..1", "ok 2 - misnumbered"],
    ["1..1", "1..1", "ok 1 - duplicate"],
  ])
    assert.throws(() => verifyTap(output(...lines)));
});
