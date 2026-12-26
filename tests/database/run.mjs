import assert from "node:assert/strict";
import { createFixture, sql } from "./fixture.mjs";
import { verifyWorker } from "./worker.mjs";
import { verifyTap } from "./tap.mjs";

const db = await createFixture();
try {
  let count = 0;
  for (const file of [
    "security_test.sql",
    "customer_identity_test.sql",
    "staff_access_test.sql",
    "catalog_stock_test.sql",
    "catalog_admin_test.sql",
    "order_history_test.sql",
    "cart_test.sql",
    "wishlist_test.sql",
    "checkout_test.sql",
    "coupons_test.sql",
    "event_discounts_test.sql",
    "promotions_test.sql",
    "reviews_test.sql",
    "worker_test.sql",
  ]) {
    count += verifyTap(await db.exec(await sql("tests/database/" + file)));
  }
  const result = await db.query(
    "select count(*)::int as remaining from auth.users",
  );
  assert.equal(result.rows[0].remaining, 0, "Test users must roll back");
  const fixture = await sql("fixtures/catalog.local.sql");
  await db.exec(fixture);
  await db.exec(fixture);
  const seeded = await db.query(
    "select available_qty from public.stock_balances order by available_qty",
  );
  assert.deepEqual(
    seeded.rows.map((row) => row.available_qty),
    [0, 6],
  );
  console.log("PASS disposable catalog fixture replay");
  if (process.argv.includes("--baseline")) {
    const { baseline } = await import("./baseline.mjs");
    await baseline(db);
  }
  await verifyWorker(db);
  if (process.argv.includes("--restore")) {
    const { restoreDrill } = await import("./restore.mjs");
    await restoreDrill(db);
  }
  console.log(
    `PASS ${count} pgTAP checks in PGlite. Synthetic Auth fixtures rolled back.`,
  );
} finally {
  await db.close();
}
