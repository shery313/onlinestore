import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";

// The native runner issues the same statements in separate psql sessions.
export async function verifyRaces(query, submitPair) {
  await query(`
 insert into public.shipping_rates(city,region,method,fee_minor,cod_limit_minor,prices_tax_inclusive,enabled)
 values('Test','Test','Fixture',100,1000000,true,true);
 insert into public.stock_ledger(variant_id,movement,on_hand_delta,reason,reference_id)
 select id,'receipt',1,'Synthetic last unit',gen_random_uuid() from public.product_variants where sku='TEST-LARGE';`);
  async function prepare(sku, withCoupon = false) {
    const token = randomBytes(32).toString("hex");
    const args = `'${token}','{"recipient_name":"Fixture","phone":"0000000","address_line":"Test","city":"Test","region":"Test"}','${randomUUID()}'`;
    await query(
      `set role anon; select public.shopping_cart('add','${token}',null,1,'fixture-product','${sku}');`,
    );
    if (withCoupon) {
      const applied = await query(
        `set role anon; select public.cart_coupon('${token}','apply','LAST-USE');`,
      );
      assert.deepEqual(JSON.parse(applied), {
        code: "LAST-USE",
        discount: 500,
      });
    }
    const quote = await query(
      `set role anon; select public.cod_checkout(${args})->>'quote';`,
    );
    assert.match(quote, /^[a-f0-9]{64}$/);
    return `set role anon; select public.cod_checkout(${args},'${quote}');`;
  }
  const first = await prepare("TEST-LARGE"),
    second = await prepare("TEST-LARGE");
  const buyers = (await submitPair(first, second)).map((s) => JSON.parse(s));
  assert.equal(
    buyers.filter((x) => x.status === "pending_confirmation").length,
    1,
  );
  assert.equal(buyers.filter((x) => x.error === "cart").length, 1);
  const same = await prepare("TEST-SMALL");
  const [a, b] = (await submitPair(same, same)).map((s) => JSON.parse(s));
  assert.equal(a.status, "pending_confirmation");
  assert.ok(a.reference);
  assert.deepEqual(a, b);
  const totals = await query(`select json_build_array(
 (select count(*) from public.orders),
 (select count(distinct order_id) from public.payment_records where status='pending_collection'),
 (select count(*) from public.outbox_events where event_type='order.created.v1'),
 (select count(*) from public.stock_ledger where movement='reserve'),
 (select available_qty from public.stock_balances join public.product_variants v on v.id=variant_id where sku='TEST-LARGE'),
 (select available_qty from public.stock_balances join public.product_variants v on v.id=variant_id where sku='TEST-SMALL'));`);
  assert.deepEqual(JSON.parse(totals), [2, 2, 2, 2, 0, 5]);

  // Use different inventory rows so the coupon must enforce its own final claim.
  await query(`
 insert into public.stock_ledger(variant_id,movement,on_hand_delta,reason,reference_id)
 select id,'receipt',1,'Synthetic coupon race',gen_random_uuid() from public.product_variants where sku='TEST-LARGE';
 insert into public.coupons(code,amount_minor,minimum_minor,starts_at,ends_at,max_uses,enabled)
 values('LAST-USE',500,1000,now()-interval '1 hour',now()+interval '1 hour',1,true);`);
  const left = await prepare("TEST-SMALL", true);
  const right = await prepare("TEST-LARGE", true);
  const claims = (await submitPair(left, right)).map((s) => JSON.parse(s));
  assert.equal(
    claims.filter((x) => x.status === "pending_confirmation").length,
    1,
  );
  assert.equal(claims.filter((x) => x.error === "coupon").length, 1);
  const redeemed = await query(`select json_build_array(
 (select uses from public.coupons where code='LAST-USE'),
 (select count(*) from public.coupon_redemptions where code='LAST-USE' and amount_minor=500),
 (select count(*) from public.orders where discount_minor=500),
 (select count(*) from public.orders),
 (select count(*) from public.outbox_events where event_type='order.created.v1'),
 (select count(*) from public.stock_ledger where movement='reserve'));`);
  assert.deepEqual(JSON.parse(redeemed), [1, 1, 1, 3, 3, 3]);
}
