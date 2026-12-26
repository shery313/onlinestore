import assert from "node:assert/strict";
const origin = "http://127.0.0.1:3224";
let cookie = "";
async function get(path) {
  const r = await fetch(origin + path, {
    headers: { cookie },
    redirect: "error",
  });
  assert.equal(r.status, 200, path);
  assert.equal(r.headers.get("x-store-fixture"), "garments");
  return r.text();
}
async function submit(path, html, choose, additional = {}) {
  const inputs = [...html.matchAll(/<form\b.*?<\/form>/gs)]
    .map(([form]) => form)
    .find((f) => f.includes(choose));
  assert.ok(inputs, "missing form " + choose);
  const form = new FormData();
  for (const [input] of inputs.matchAll(/<input[^>]*>/g)) {
    const k = input.match(/name="([^"]+)"/)?.[1];
    if (k)
      form.set(
        k,
        (input.match(/value="([^"]*)"/)?.[1] ?? "")
          .replaceAll("&quot;", '"')
          .replaceAll("&amp;", "&"),
      );
  }
  for (const [k, v] of Object.entries(additional)) form.set(k, v);
  const r = await fetch(origin + path, {
    method: "POST",
    body: form,
    headers: { origin, cookie },
    redirect: "manual",
  });
  if (r.headers.get("set-cookie"))
    cookie = r.headers.get("set-cookie").split(";")[0];
  assert.ok(r.status === 200 || r.status === 303, choose + " " + r.status);
  return r.text();
}
const quick = JSON.parse(await get("/api/quick-view?slug=belted-trench-coat"));
assert.equal(quick.variants.length, 8);
assert.equal(
  quick.variants.find((v) => v.sku === "SLN-TR-ESPRESSO-L").photo.alt,
  "Espresso Belted Trench Coat",
);
const quickSold = JSON.parse(
  await get("/api/quick-view?slug=brushed-overshirt"),
);
assert.equal(
  quickSold.variants.find((v) => v.sku === "SLN-OS-CHARCOAL-XL").in_stock,
  false,
);
console.log("PASS quick view live photo, stock, 8 variants");
const tee = "/products/heavyweight-crew-tee";
await submit(tee, await get(tee), "product-purchase", { units: "1" });
const small = await get("/cart");
assert.ok(small.includes("550.00") && !small.includes('coupon-suggest"'));
const ineligible = await submit("/cart", small, "coupon-entry", {
  code: "SOLEN500",
});
assert.ok(ineligible.includes("minimum spend"));
assert.ok(!(await get("/cart")).includes('coupon-current"'));
console.log("PASS ineligible tee, PKR 550 shortfall");
cookie = "";
const coat = "/products/belted-trench-coat?sku=SLN-TR-ESPRESSO-L";
const detail = await get(coat);
for (const text of [
  "SOLEN500",
  "Increase quantity",
  "View full-size photo",
  "SLN-TR-ESPRESSO-L",
])
  assert.ok(detail.includes(text), text);
await submit(coat, detail, "product-purchase", { units: "1" });
const initial = await get("/cart");
const invalid = await submit("/cart", initial, "coupon-entry", {
  code: "UNKNOWN",
});
assert.ok(invalid.includes("minimum spend"));
const applied = await submit("/cart", await get("/cart"), "coupon-entry", {
  code: "solen500",
  discount: "9999999",
  total: "0",
});
assert.ok(
  applied.includes('coupon-current"') && applied.includes("12,300.00"),
  "applied result",
);
const refreshed = await get("/cart");
assert.ok(
  refreshed.includes('coupon-current"') && refreshed.includes("12,300.00"),
);
const check = await get("/checkout");
assert.ok(check.includes('coupon-current"') && check.includes("12,300.00"));
const remove = await submit("/checkout", check, "coupon-current");
assert.ok(remove.includes('coupon-entry"') && !remove.includes("12,300.00"));
const newCheck = await get("/checkout");
const suggested = await submit("/checkout", newCheck, "coupon-suggest");
assert.ok(
  suggested.includes('coupon-current"') && suggested.includes("12,300.00"),
);
console.log(
  "PASS manual code, invalid, forged totals ignored, persistence, remove, one-tap at checkout",
);
const review = await submit(
  "/checkout",
  await get("/checkout"),
  "delivery-fields",
  { total: "0", discount: "9999999" },
);
assert.ok(
  review.includes("12,450.00") &&
    review.includes("500.00") &&
    review.includes("150.00") &&
    review.includes("SOLEN500"),
);
const placed = await submit("/checkout", review, "purchase-review", {
  action_type: "place",
});
assert.ok(placed.includes("No payment has been collected."));
const again = await submit("/checkout", review, "purchase-review", {
  action_type: "place",
});
assert.ok(again.includes("No payment has been collected."));
const ref = (h) => h.replaceAll("<!-- -->", "").match(/#([A-F0-9]{16})/i)?.[1];
assert.ok(ref(placed));
assert.equal(ref(placed), ref(again));
assert.ok((await get("/cart")).includes("Your cart is empty"));
console.log(
  "PASS PKR 12,800 - 500 + 150 = 12,450.00 unpaid COD, same retry reference and cleared bag",
);

// Repeat with a separate guest and the same SKU, quantity and delivery fixture.
cookie = "";
await submit(coat, await get(coat), "product-purchase", { units: "1" });
const standard = await submit(
  "/checkout",
  await get("/checkout"),
  "delivery-fields",
);
assert.ok(standard.includes("12,950.00") && !standard.includes("12,450.00"));
const receipt = await submit("/checkout", standard, "purchase-review", {
  action_type: "place",
});
assert.ok(receipt.includes("No payment has been collected."));
assert.ok(ref(receipt));
assert.notEqual(ref(receipt), ref(placed));
console.log("PASS without coupon PKR 12,950.00 unpaid COD, distinct order");

cookie = "";
const offers = await get("/");
assert.ok(
  offers.includes("STYLE10") &&
    offers.includes("PAIR15") &&
    offers.includes('role="timer"'),
);
assert.ok(
  detail.includes("No published reviews yet.") &&
    detail.includes("Sign in to review or report"),
);
await submit(coat, await get(coat), "product-purchase", { units: "1" });
const single = await get("/cart");
assert.ok(single.includes("2,200.00") && single.includes("both pieces"));
await submit("/cart", single, "coupon-entry", { code: "PAIR15" });
assert.ok(!(await get("/cart")).includes('coupon-current"'));
await submit("/cart", await get("/cart"), "coupon-entry", { code: "STYLE10" });
const ten = await get("/cart");
assert.ok(ten.includes("11,520.00") && ten.includes("3,480.00"));
const singleReview = await submit(
  "/checkout",
  await get("/checkout"),
  "delivery-fields",
);
assert.ok(
  singleReview.includes("11,670.00") && singleReview.includes("STYLE10"),
);
await submit("/cart", ten, "coupon-current");
const sweater = "/products/ribbed-knit-sweater";
await submit(sweater, await get(sweater), "product-purchase", { units: "1" });
await submit("/cart", await get("/cart"), "coupon-entry", { code: "PAIR15" });
const paired = await get("/cart");
assert.ok(
  paired.includes("16,405.00") &&
    paired.includes("You qualify for free delivery."),
);
const pairReview = await submit(
  "/checkout",
  await get("/checkout"),
  "delivery-fields",
  { fee: "999", discount: "1" },
);
assert.ok(
  pairReview.includes("PAIR15") &&
    pairReview.includes("16,405.00") &&
    pairReview.includes("2,895.00") &&
    !pairReview.includes("16,555.00"),
);
const pairReceipt = await submit("/checkout", pairReview, "purchase-review", {
  action_type: "place",
});
assert.ok(
  pairReceipt.includes("No payment has been collected.") && ref(pairReceipt),
);
console.log(
  "PASS flash codes, empty review state, percentage savings, bundle eligibility and PKR 16,405 unpaid COD with free delivery",
);
