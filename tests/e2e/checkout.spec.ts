import { test, expect, type Locator } from "@playwright/test";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

// Use the locked Next build's bundled web-vitals only in the disposable browser.
const requireFromRoot = createRequire(process.cwd() + "/package.json");
const vitals = readFileSync(
  requireFromRoot.resolve("next/dist/compiled/web-vitals"),
  "utf8",
);

for (const width of [320, 390, 768, 1440]) {
  test("keyboard COD purchase at " + width + "px", async ({ page }, info) => {
    test.skip(
      process.env.COD_PREVIEW !== "1",
      "Requires disposable loopback COD fixture",
    );
    await page.setViewportSize({ width, height: 800 });
    const samples: Record<string, number> = {};
    page.on("console", (msg) => {
      const match = /^fixture:(LCP|INP|CLS):([0-9.]+)$/.exec(msg.text());
      if (match)
        samples[match[1]] = Math.max(samples[match[1]] ?? 0, Number(match[2]));
    });
    await page.addInitScript({
      content: `(()=>{
 const module={exports:{}};
 ${vitals}
 for(const name of ["LCP","INP","CLS"])module.exports["on"+name](
 m=>console.log("fixture:"+name+":"+m.value),{reportAllChanges:true});
})();`,
    });
    async function tabTo(target: Locator) {
      await expect(target).toBeVisible();
      for (let n = 0; n < 45; n++) {
        if (await target.evaluate((el) => el === document.activeElement))
          return;
        await page.keyboard.press("Tab");
      }
      await expect(target).toBeFocused();
    }
    async function activate(target: Locator) {
      await tabTo(target);
      await page.keyboard.press("Enter");
    }
    async function layout() {
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
    }
    await page.goto("/product?slug=fixture-product");
    await expect(page.getByAltText("Synthetic preview")).toBeVisible();
    await layout();
    await activate(page.getByRole("button", { name: "Add to cart" }));
    await activate(page.getByRole("link", { name: "View bag" }));
    await expect(page).toHaveURL(/\/cart$/);
    await layout();
    await activate(
      page.getByRole("link", { name: "Cash on delivery checkout" }),
    );
    for (const [name, value] of Object.entries({
      recipient_name: "Fixture",
      phone: "0000000",
      address_line: "Fixture",
      city: "Test",
      region: "Test",
    })) {
      const field = page.locator('input[name="' + name + '"]');
      await tabTo(field);
      await page.keyboard.type(value);
    }
    await layout();
    await activate(page.getByRole("button", { name: "Review order" }));
    await expect(page.getByText("PKR 1,650.00", { exact: true })).toBeVisible();
    await layout();
    await activate(page.getByRole("button", { name: "Place COD order" }));
    await expect(
      page.getByRole("heading", { name: "Order received" }),
    ).toBeVisible();
    await expect(page.getByText(/^#[A-F0-9]{16}$/)).toBeVisible();
    await expect(
      page.getByText("No payment has been collected."),
    ).toBeVisible();
    await layout();
    await page.goto("/cart");
    await expect(page.getByText("Your cart is empty")).toBeVisible();
    await page.goto("about:blank");
    const report = JSON.stringify({
      width,
      browser: page.context().browser()?.version(),
      maxPerDocument: samples,
    });
    console.log(report);
    await info.attach("fixture-vitals", {
      body: report,
      contentType: "application/json",
    });
    expect(Object.keys(samples).sort()).toEqual(["CLS", "INP", "LCP"]);
  });
}

test("published home item supports an explicit quick add", async ({ page }) => {
  test.skip(process.env.COD_PREVIEW !== "1", "Requires disposable catalog");
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Best Sellers" }),
  ).toBeVisible();
  await expect(page.getByText("PKR 1,500.00", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Add to bag" }).click();
  await page
    .getByRole("dialog", { name: "Shopping bag" })
    .getByRole("link", { name: "View bag" })
    .click();
  await expect(page).toHaveURL(/\/cart$/);
  await expect(page.getByRole("link", { name: "Cart (1)" })).toBeVisible();
  await expect(
    page.getByRole("spinbutton", { name: /TEST-SMALL/ }),
  ).toBeVisible();
});
