import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { pgtap } from "@electric-sql/pglite-pgtap";

// Only the disposable runner calls this after creating and dispatching a
// synthetic COD order. Never accept a path, remote connection or external dump.
async function snapshot(db) {
  const { rows } = await db.query(`
 select o.id,o.order_number,o.status,o.total_minor,i.variant_id,i.quantity,i.line_total_minor,
 b.on_hand_qty,b.reserved_qty,b.available_qty,
 (select sum(on_hand_delta) from public.stock_ledger where variant_id=i.variant_id) as ledger_on_hand,
 (select sum(reserved_delta) from public.stock_ledger where variant_id=i.variant_id) as ledger_reserved,
 (select jsonb_agg(status order by created_at,id) from public.payment_records where order_id=o.id) as payments,
 (select jsonb_agg(status order by created_at,id) from public.order_status_history where order_id=o.id) as history,
 (select jsonb_agg(jsonb_build_array(e.id,e.event_type,j.status,n.intent) order by e.id)
 from public.outbox_events e left join public.job_receipts j on j.event_id=e.id
 left join public.notification_sink n on n.event_id=e.id where e.order_id=o.id) as jobs
 from public.orders o join public.order_items i on i.order_id=o.id
 join public.stock_balances b on b.variant_id=i.variant_id order by o.id,i.variant_id`);
  assert.equal(rows.length, 1);
  const row = rows[0];
  assert.equal(row.status, "shipped");
  assert.deepEqual(row.payments, ["pending_collection"]);
  assert.equal(row.history.length, 5);
  assert.equal(row.jobs.length, 6);
  assert.equal(row.on_hand_qty, 5);
  assert.equal(row.reserved_qty, 0);
  assert.equal(Number(row.ledger_on_hand), row.on_hand_qty);
  assert.equal(Number(row.ledger_reserved), row.reserved_qty);
  assert.equal(row.available_qty, row.on_hand_qty - row.reserved_qty);
  return rows;
}
export async function restoreDrill(source) {
  const expected = await snapshot(source);
  const start = performance.now();
  const archive = await source.dumpDataDir("none");
  const saved = performance.now();
  const restored = new PGlite({ extensions: { pgtap }, loadDataDir: archive });
  try {
    await restored.waitReady;
    assert.deepEqual(await snapshot(restored), expected);
    await restored.exec("set role anon");
    await assert.rejects(restored.query("select * from public.outbox_events"), {
      code: "42501",
    });
    await assert.rejects(restored.query("select id from public.orders"), {
      code: "42501",
    });
    await restored.exec("set role authenticated");
    assert.equal(
      (await restored.query("select order_number from public.orders")).rows
        .length,
      0,
    );
    await restored.exec("reset role");
    await restored.exec(
      "insert into public.stock_ledger(variant_id,movement,on_hand_delta,reason,reference_id) select variant_id,'receipt',1,'Disposable restore check',gen_random_uuid() from public.order_items",
    );
    assert.equal(
      (
        await restored.query(
          "select on_hand_qty from public.stock_balances join public.order_items using(variant_id)",
        )
      ).rows[0].on_hand_qty,
      6,
    );
    assert.deepEqual(await snapshot(source), expected);
    console.log(
      "PASS isolated synthetic restore",
      JSON.stringify({
        bytes: archive.size,
        backupMs: Math.round(saved - start),
        restoreAndVerifyMs: Math.round(performance.now() - saved),
      }),
    );
  } finally {
    await restored.close();
  }
}
