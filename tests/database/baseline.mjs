import { verifyRaces } from "./races.mjs";
import { PGlite } from "@electric-sql/pglite";
import { pgtap } from "@electric-sql/pglite-pgtap";
import assert from "node:assert/strict";
import os from "node:os";
import { randomUUID, randomBytes } from "node:crypto";

function stats(samples) {
  const ordered = samples.toSorted((a, b) => a - b);
  const percentile = (p) =>
    Math.round(ordered[Math.ceil(p * ordered.length) - 1] * 10) / 10;
  return {
    count: samples.length,
    p50Ms: percentile(0.5),
    p95Ms: percentile(0.95),
    maxMs: percentile(1),
  };
}
async function scenario(archive, buyers, readers) {
  const supply = readers ? 6 : 50;
  const db = new PGlite({ extensions: { pgtap }, loadDataDir: archive });
  try {
    await db.exec(`
 insert into public.shipping_rates(city,region,method,fee_minor,cod_limit_minor,prices_tax_inclusive,enabled)
 values('Test','Test','Fixture',100,1000000,true,true);
 `);
    if (supply > 6)
      await db.query(
        "insert into public.stock_ledger(variant_id,movement,on_hand_delta,reason,reference_id) select id,'receipt',$1,'Load fixture',gen_random_uuid() from public.product_variants where sku='TEST-SMALL'",
        [supply - 6],
      );
    await db.exec("set role anon");
    const carts = [];
    for (let i = 0; i < buyers; i++) {
      const token = randomBytes(32).toString("hex");
      await db.query(
        "select public.shopping_cart('add',$1,null,1,'fixture-product','TEST-SMALL')",
        [token],
      );
      const input = [
        token,
        JSON.stringify({
          recipient_name: "Fixture",
          phone: "0000000",
          address_line: "Test",
          city: "Test",
          region: "Test",
        }),
        randomUUID(),
      ];
      const { rows } = await db.query(
        "select public.cod_checkout($1,$2,$3)->>'quote' q",
        input,
      );
      assert.ok(rows[0].q);
      carts.push([...input, rows[0].q]);
    }
    const checkout = "select public.cod_checkout($1,$2,$3,$4) d";
    const search = "select slug from public.search_catalog('product')";
    const writes = [],
      reads = [];
    const start = performance.now();
    const pending = [];
    for (const cart of carts) {
      // Each checkout follows five browse reads in the mixed burst.
      for (let i = 0; i < readers / buyers; i++)
        pending.push(
          db.query(search).then(({ rows }) => {
            reads.push(performance.now() - start);
            assert.deepEqual(rows, [{ slug: "fixture-product" }]);
          }),
        );
      pending.push(
        db.query(checkout, cart).then(({ rows }) => {
          writes.push(performance.now() - start);
          return rows[0].d;
        }),
      );
    }
    const results = (await Promise.all(pending)).filter(Boolean);
    assert.equal(
      results.filter((r) => r.status === "pending_confirmation").length,
      supply,
    );
    assert.equal(
      results.filter((r) => r.error === "cart").length,
      buyers - supply,
    );
    assert.deepEqual(
      (await db.query(checkout, carts[0])).rows[0].d,
      results[0],
    );
    await db.exec("reset role");
    const { rows } = await db.query(`select
 (select count(*)::int from public.orders) orders,
 (select count(distinct order_id)::int from public.payment_records where status='pending_collection') unpaid,
 (select count(distinct order_id)::int from public.outbox_events where event_type='order.created.v1') events,
 (select count(*)::int from public.outbox_events) total_events,
 (select sum(reserved_delta)::int from public.stock_ledger) reserved,
 (select sum(available_qty)::int from public.stock_balances) available`);
    assert.deepEqual(rows[0], {
      orders: supply,
      unpaid: supply,
      events: supply,
      total_events: supply,
      reserved: supply,
      available: 0,
    });
    console.log(
      JSON.stringify({
        checkout: stats(writes),
        search: readers ? stats(reads) : null,
        rejected: buyers - supply,
        ...rows[0],
      }),
    );
  } finally {
    await db.close();
  }
}
export async function baseline(db) {
  console.log(
    "PGlite single session, elapsed from burst submission",
    new Date().toISOString(),
    process.version,
    os.platform(),
    os.cpus()[0].model,
    os.availableParallelism(),
    Math.round(os.totalmem() / 2 ** 30) + " GiB",
  );
  const archive = await db.dumpDataDir("none");
  await scenario(archive, 50, 0);
  await scenario(archive, 20, 100);
  const rehearsal = new PGlite({ extensions: { pgtap }, loadDataDir: archive });
  try {
    const query = async (statement) => {
      const row = (await rehearsal.exec(statement)).at(-1).rows[0];
      await rehearsal.exec("reset role");
      const value = row && Object.values(row)[0];
      return typeof value === "string" ? value : JSON.stringify(value);
    };
    await verifyRaces(query, async (a, b) => [await query(a), await query(b)]);
    console.log(
      "PASS serial rehearsal of native test SQL (no lock contention)",
    );
  } finally {
    await rehearsal.close();
  }
}
