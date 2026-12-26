import assert from "node:assert/strict";

export function verifyTap(results) {
  const lines = results.flatMap(({ rows }) =>
    rows.flatMap((row) =>
      Object.values(row).flatMap((cell) => String(cell).split("\n")),
    ),
  );
  const plan = lines.filter((line) => /^1\.\.\d+$/.test(line));
  assert.equal(plan.length, 1, "Missing or duplicate pgTAP plan");
  const count = Number(plan[0].slice(3));
  assert.ok(count > 0, "Empty test plan");
  const assertions = lines.filter((line) => line !== plan[0] && line.trim());
  assert.equal(
    assertions.length,
    count,
    "Incomplete or unexpected pgTAP output",
  );
  assertions.forEach((line, i) => {
    assert.match(
      line,
      new RegExp(`^ok ${i + 1}(?: - .*)?$`),
      `Failed pgTAP assertion ${i + 1}`,
    );
    assert.doesNotMatch(line, /#\s*(skip|todo)/i);
  });
  return count;
}
