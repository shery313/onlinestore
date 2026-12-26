import assert from "node:assert/strict";
import { runBatch } from "../../src/modules/notifications/worker.ts";

export async function verifyWorker(db) {
  await db.exec(`
 insert into public.shipping_rates(city,region,method,fee_minor,cod_limit_minor,prices_tax_inclusive,enabled)
 values('Test','Test','Fixture',100,1000000,true,true);
 set role anon;
 select public.shopping_cart('add',repeat('d',64),null,1,'fixture-product','TEST-SMALL');
 `);
  const input = [
    "d".repeat(64),
    JSON.stringify({
      recipient_name: "Fixture",
      phone: "0000000",
      address_line: "Test",
      city: "Test",
      region: "Test",
    }),
    "00000000-0000-4000-8000-000000000077",
  ];
  const quote = (
    await db.query("select public.cod_checkout($1,$2,$3)->>'quote' q", input)
  ).rows[0].q;
  assert.ok(quote);
  const receipt = (
    await db.query("select public.cod_checkout($1,$2,$3,$4) d", [
      ...input,
      quote,
    ])
  ).rows[0].d;
  assert.equal(receipt.status, "pending_confirmation");
  await db.exec(`
 reset role;
 insert into public.outbox_events(order_id,event_type) select id,'future.event.v2' from public.orders;
 `);
  const logs = [];
  const log = (record) => logs.push(record);
  async function rpc(name, args) {
    const queries = {
      dispatch_events: [
        "select public.dispatch_events($1) d",
        [args.batch_size],
      ],
      claim_event: ["select public.claim_event() d", []],
      finish_event: [
        "select public.finish_event($1,$2,$3) d",
        [args.event_key, args.lease, args.outcome],
      ],
    };
    const [query, values] = queries[name];
    await db.exec("set role service_role");
    try {
      return (await db.query(query, values)).rows[0].d;
    } finally {
      await db.exec("reset role");
    }
  }
  const calls = [];
  const adapter = {
    async prepare(event, key) {
      calls.push(key);
      assert.equal(event, "order.created.v1");
      throw new Error("private fixture");
    },
  };
  const batch = await runBatch({ rpc, log, adapter });
  assert.equal(batch.errors, 2);
  assert.equal(calls.length, 1);
  assert.equal(JSON.stringify(logs).includes("private fixture"), false);
  const scalar = async (query) => (await db.query(query)).rows[0].n;
  assert.equal(
    await scalar("select count(*)::int n from public.notification_sink"),
    0,
  );
  assert.equal(
    await scalar("select sum(reserved_qty)::int n from public.stock_balances"),
    1,
  );
  assert.equal(
    await scalar("select status n from public.payment_records"),
    "pending_collection",
  );
  assert.equal(
    await scalar(
      "select count(*)::int n from public.job_receipts where status='dead' and failure_code='unsupported_event'",
    ),
    1,
  );
  assert.equal(
    await scalar("select status n from public.orders"),
    "pending_confirmation",
  );
  await db.exec(
    "select pgmq.set_vt('store_events',message_id,0) from public.job_receipts where status='retry'",
  );
  assert.equal((await runBatch({ rpc, log })).errors, 0);
  assert.equal(
    await scalar("select count(*)::int n from public.notification_sink"),
    1,
  );
  await db.exec(`
    insert into auth.users(id) values('00000000-0000-4000-8000-000000000077');
    insert into public.staff_roles(name) values('Fixture');
    insert into public.staff_memberships(user_id,role_id) select '00000000-0000-4000-8000-000000000077',id from public.staff_roles;
    insert into public.staff_permissions(role_id,permission) select id,unnest(array['admin.access','orders.read','orders.fulfill']) from public.staff_roles;
    set role authenticated;
    set request.jwt.claims='{"sub":"00000000-0000-4000-8000-000000000077","aal":"aal2"}';
  `);
  let prev = "pending_confirmation";
  for (const target of [
    "confirmed",
    "processing",
    "packed",
    "shipped",
    "shipped",
  ]) {
    const state = await db.query(
      "select public.fulfill_order(public.staff_orders()->0->>'order_number',$1,$2,'Test','Fixture','TEST',null) n",
      [target === "shipped" ? "packed" : prev, target],
    );
    assert.equal(state.rows[0].n, "ok");
    prev = target;
  }
  await db.exec("reset role");
  assert.equal((await runBatch({ rpc, log })).errors, 0);
  assert.equal((await runBatch({ rpc, log })).errors, 0);
  assert.equal(
    await scalar(
      "select count(*)::int n from public.job_receipts where status='ignored'",
    ),
    3,
  );
  assert.equal(
    await scalar(
      "select count(*)::int n from public.notification_sink where intent='shipment'",
    ),
    1,
  );
  assert.equal(
    await scalar("select count(*)::int n from public.notification_sink"),
    2,
  );
  assert.equal(
    await scalar(
      "select count(*)::int n from public.job_receipts where attempts=2 and status='completed'",
    ),
    1,
  );
  console.log("PASS committed worker outage, retry, routing and idempotency");
}
