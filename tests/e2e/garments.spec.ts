import { expect, test, type Page, type TestInfo } from "@playwright/test";
test.skip(
  process.env.GARMENTS_PREVIEW !== "1",
  "Only the disposable SOLEN catalog",
);

test.beforeEach(async ({ request }) => {
  const preview = await request.get("/", { maxRedirects: 0 });
  expect(preview.status()).toBe(200);
  expect(preview.headers()["x-store-fixture"]).toBe("garments");
});

async function capture(page: Page, info: TestInfo, screen: string) {
  const width = page.viewportSize()!.width;
  await page.evaluate(() =>
    document.fonts.ready.then(() => window.scrollTo(0, 0)),
  );
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(width);
  const name = screen + "-" + width;
  const path = info.outputPath(name + ".png");
  await page.screenshot({ path, fullPage: true, animations: "disabled" });
  await info.attach(name, { path, contentType: "image/png" });
}

for (const width of [320, 390, 768, 1440]) {
  test("SOLEN storefront at " + width + "px", async ({ page }, info) => {
    await page.setViewportSize({ width, height: 860 });
    await page.goto("/");
    await expect(
      page.getByRole("heading", { name: "Best Sellers" }),
    ).toBeVisible();
    const cards = page.locator("#collection").getByRole("article");
    await expect(page.locator("#new-in article")).toHaveCount(4);
    await expect(cards).toHaveCount(4);
    await expect(page.locator(".category-tile")).toHaveCount(4);
    await expect(page.locator("#lookbook .piece")).toHaveCount(4);
    const firstRow = await cards.evaluateAll(
      (elements) =>
        elements.filter(
          (el) =>
            el.getBoundingClientRect().top ===
            elements[0].getBoundingClientRect().top,
        ).length,
    );
    expect(firstRow).toBe(width > 850 ? 4 : 2);
    for (const image of await page.locator("main img").all()) {
      await image.scrollIntoViewIfNeeded();
      await expect
        .poll(() =>
          image.evaluate((el) => (el as HTMLImageElement).naturalWidth),
        )
        .toBeGreaterThan(0);
    }
    await capture(page, info, "home");
    const button = cards.nth(1).getByRole("button", { name: /add to bag/i });
    if (width > 850) {
      await cards.nth(1).hover();
    }
    await expect(button).toHaveCSS("opacity", "1");
    await button.click();
    await page
      .getByRole("dialog", { name: "Shopping bag" })
      .getByRole("link", { name: "View bag" })
      .click();
    await expect(page).toHaveURL(/\/cart$/);
    await expect(page.getByRole("link", { name: "Cart (1)" })).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Ribbed Knit Sweater" }),
    ).toBeVisible();
    await expect(
      page.getByRole("spinbutton", { name: /SLN-RK-OAT-M/ }),
    ).toHaveValue("1");
    await expect(page.getByAltText("Oat Ribbed Knit Sweater")).toHaveJSProperty(
      "complete",
      true,
    );
    await expect
      .poll(() =>
        page
          .locator(".bag-photo img")
          .evaluate((el) => (el as HTMLImageElement).naturalWidth),
      )
      .toBeGreaterThan(0);
    await capture(page, info, "bag");
  });
}
test("lookbook, category and search lead to the selected piece", async ({
  page,
}) => {
  await page.goto("/");
  await page.evaluate(
    () => (document.documentElement.dataset.session = "original"),
  );
  await page
    .getByRole("navigation", { name: "Collections", exact: true })
    .getByRole("link", { name: /lookbook/i })
    .click();
  await expect(
    page.getByRole("heading", { name: "The Lookbook" }),
  ).toBeVisible();
  await expect(page).toHaveURL(/\/#lookbook$/);
  await expect(page.locator("html")).toHaveAttribute(
    "data-session",
    "original",
  );
  await expect(page.locator(".mast")).toHaveCSS("position", "sticky");
  await expect
    .poll(() =>
      page.locator(".mast").evaluate((el) => el.getBoundingClientRect().top),
    )
    .toBe(0);
  await expect(page.locator("#looks-title")).toBeInViewport();
  await page.locator("#piece-Tailoring").click();
  const modal = page.getByRole("dialog", { name: "Lookbook" });
  await expect(
    modal.getByRole("heading", { name: "Relaxed Linen Shirt" }),
  ).toBeVisible();
  await expect(
    modal.getByRole("link", { name: "Shop this look" }),
  ).toHaveAttribute("href", "/products/relaxed-linen-shirt?sku=SLN-LS-IVORY-M");
  await page.keyboard.press("ArrowRight");
  await expect(
    modal.getByRole("heading", { name: "Wide-Leg Trousers" }),
  ).toBeVisible();
  await page.keyboard.press("ArrowLeft");
  await expect(
    modal.getByRole("heading", { name: "Relaxed Linen Shirt" }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator("#piece-Tailoring")).toBeFocused();
  await page
    .locator("#categories")
    .getByRole("link", { name: /knitwear/i })
    .click();
  await expect(page).toHaveURL(/\/category\/knitwear$/);
  await expect(page.locator(".catalog-item")).toHaveCount(4);
  await page.getByRole("button", { name: "Search", exact: true }).click();
  const search = page.getByRole("dialog").getByRole("searchbox");
  await search.fill("linen");
  await search.press("Enter");
  await expect(page).toHaveURL(/\/search\?q=linen$/);
  await page.locator(".catalog-item h2 a").click();
  await expect(
    page.getByRole("heading", { name: "Relaxed Linen Shirt" }),
  ).toBeVisible();
});

test("mobile menu opens shoppable looks and unavailable sizes cannot be added", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByRole("button", { name: "Open menu" }).click();
  const menu = page.getByRole("dialog", { name: "Menu" });
  await menu.getByRole("link", { name: "Lookbook" }).click();
  await page.locator("#piece-Outerwear").click();
  const modal = page.getByRole("dialog", { name: "Lookbook" });
  await modal.getByRole("button", { name: /Next/ }).click();
  await modal.getByRole("link", { name: "Shop this look" }).click();
  await expect(page).toHaveURL(
    /\/products\/ribbed-knit-sweater\?sku=SLN-RK-OAT-M$/,
  );
  await page.goto("/products/brushed-overshirt?sku=SLN-OS-CHARCOAL-XL");
  await expect(
    page.getByText("Out of stock", { exact: true }).filter({ visible: true }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Add to cart" })).toHaveCount(
    0,
  );
  await capture(page, info, "sold-out");
});

test("garment choices keep the size, image, cart and sample checkout aligned", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/products/belted-trench-coat");
  const sizes = page.getByRole("navigation", { name: "Size" });
  await sizes.getByRole("link", { name: "L", exact: true }).click();
  await expect(
    sizes.getByRole("link", { name: "L", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  await page
    .getByRole("navigation", { name: "Color" })
    .getByRole("link", { name: "Espresso" })
    .click();
  await expect(
    sizes.getByRole("link", { name: "L", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  await expect(page.getByAltText("Espresso Belted Trench Coat")).toBeVisible();
  const enlarge = page.getByRole("button", { name: "View full-size photo" });
  await enlarge.click();
  const photo = page.getByRole("dialog", { name: "Product photo" });
  await photo.getByRole("button", { name: "Zoom in" }).click();
  await expect(photo.getByRole("button", { name: "Zoom out" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(enlarge).toBeFocused();
  await page.getByRole("button", { name: "Increase quantity" }).click();
  await expect(page.getByRole("spinbutton", { name: "Quantity" })).toHaveValue(
    "2",
  );
  await page.getByRole("button", { name: "Decrease quantity" }).click();
  await expect(page.getByRole("spinbutton", { name: "Quantity" })).toHaveValue(
    "1",
  );
  await capture(page, info, "product");
  await page.getByRole("button", { name: "Add to cart" }).click();
  await page
    .getByRole("dialog", { name: "Shopping bag" })
    .getByRole("link", { name: "View bag" })
    .click();
  await expect(
    page.getByRole("spinbutton", { name: /SLN-TR-ESPRESSO-L/ }),
  ).toHaveValue("1");
  await expect(page.getByAltText("Espresso Belted Trench Coat")).toBeVisible();
  await page.getByRole("link", { name: "Cash on delivery checkout" }).click();
  const recipient = page.locator("[name=recipient_name]");
  await expect(recipient).toHaveValue("Sample Guest");
  await expect(recipient).not.toBeEditable();
  await page.getByRole("button", { name: "Review order" }).click();
  await expect(page.getByText("PKR 12,950.00", { exact: true })).toBeVisible();
  await capture(page, info, "review");
  await page.getByRole("button", { name: "Place COD order" }).click();
  await expect(
    page.getByRole("heading", { name: "Order received" }),
  ).toBeVisible();
  await expect(page.getByText("No payment has been collected.")).toBeVisible();
});

test("Quick view selection and a single coupon reach the final COD review", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(
    page.getByRole("button", { name: "Copy coupon SOLEN500" }),
  ).toBeVisible();
  const trigger = page.getByRole("button", {
    name: "Quick view Belted Trench Coat",
  });
  await trigger.click();
  const quick = page.getByRole("dialog", { name: "Quick view" });
  await quick.getByRole("button", { name: "Espresso", exact: true }).click();
  await quick.getByRole("button", { name: "L", exact: true }).click();
  await expect(
    quick.getByRole("button", { name: "Espresso", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(
    quick.getByRole("link", { name: "View full details" }),
  ).toHaveAttribute("href", /SLN-TR-ESPRESSO-L/);
  await quick.getByRole("button", { name: "Add to bag" }).click();
  await page
    .getByRole("dialog", { name: "Shopping bag" })
    .getByRole("link", { name: "View bag" })
    .click();
  await expect(page).toHaveURL(/\/cart$/);
  await expect(
    page.getByRole("spinbutton", { name: /SLN-TR-ESPRESSO-L/ }),
  ).toHaveValue("1");
  const field = page.getByLabel("Coupon code", { exact: true });
  const apply = page.getByRole("button", { name: "Apply", exact: true });
  await field.fill("NOTVALID");
  await apply.click();
  await expect(page.getByRole("alert")).toContainText("doesn’t apply");
  await field.fill("solen500");
  await apply.click();
  await expect(page.getByText("SOLEN500 applied")).toBeVisible();
  await expect(page.getByText("PKR 12,300.00", { exact: true })).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "Remove coupon" }).click();
  await expect(field).toBeVisible();
  await page.getByRole("link", { name: "Cash on delivery checkout" }).click();
  await page.getByRole("button", { name: "Apply SOLEN500" }).click();
  await expect(page.getByText("SOLEN500 applied")).toBeVisible();
  await capture(page, info, "coupon-checkout");
  await page.getByRole("button", { name: "Review order" }).click();
  await expect(page.getByText("Discount · SOLEN500")).toBeVisible();
  await expect(page.getByText("−PKR 500.00", { exact: true })).toBeVisible();
  await expect(page.getByText("PKR 12,450.00", { exact: true })).toBeVisible();
  await capture(page, info, "coupon-review");
  await page.getByRole("button", { name: "Place COD order" }).click();
  await expect(page.getByText("No payment has been collected.")).toBeVisible();
});

test("coupon minimum and desktop dialog keyboard controls", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  const card = page.locator("#collection article").nth(1);
  await card.hover();
  const trigger = card.getByRole("button", { name: /Quick view/ });
  await trigger.click();
  await expect(page.getByRole("dialog", { name: "Quick view" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
  await page.goto("/products/heavyweight-crew-tee");
  await page.getByRole("button", { name: "Add to cart" }).click();
  await page
    .getByRole("dialog", { name: "Shopping bag" })
    .getByRole("link", { name: "View bag" })
    .click();
  await expect(page.getByText(/Add PKR 550.00 more/)).toBeVisible();
  await page.getByLabel("Coupon code", { exact: true }).fill("SOLEN500");
  await page.getByRole("button", { name: "Apply", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("minimum spend");
  await expect(page.getByText("SOLEN500 applied")).toHaveCount(0);
});

test("campaign and collection motion respect reduced motion", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/");
  const image = page.locator(".campaign > img");
  await expect(image).toHaveCSS("animation-name", "campaign-focus");
  const card = page.locator("#collection article").first();
  await card.scrollIntoViewIfNeeded();
  await expect(card).toHaveCSS("animation-name", "collection-rise");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(image).toHaveCSS("animation-name", "none");
  await expect(card).toHaveCSS("animation-name", "none");
  await expect(card).toBeVisible();
});

test("mobile Lookbook controls move the rail without navigating away", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/#lookbook");
  const rail = page.locator("#looks-track");
  await page.getByRole("button", { name: "Next looks" }).click();
  await expect
    .poll(() => rail.evaluate((el) => el.scrollLeft))
    .toBeGreaterThan(0);
  await page.getByRole("button", { name: "Previous looks" }).click();
  await expect.poll(() => rail.evaluate((el) => el.scrollLeft)).toBe(0);
  await expect(page).toHaveURL(/\/#lookbook$/);
});

test("guest wishlist, alternate photo, recent history and bag removal", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1366, height: 840 });
  await page.goto("/");
  const coat = page.locator("#collection article").first();
  await coat.locator(".swap-photo").hover();
  await expect(coat.getByText("Also in Espresso")).toBeVisible();
  await coat.locator(".save-heart").click();
  await expect(coat.locator(".save-heart")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.reload();
  await page.getByRole("button", { name: "Wishlist", exact: true }).click();
  const drawer = page.getByRole("dialog", { name: "Wishlist" });
  await drawer.getByRole("link", { name: /Belted Trench Coat/ }).click();
  await expect(page.locator(".save-detail")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.locator(".save-detail").click();
  await expect(page.locator(".save-detail")).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await page.goto("/products/heavyweight-crew-tee");
  await expect(page.locator(".recent-list")).toContainText(
    "Belted Trench Coat",
  );
  await page.getByRole("button", { name: "Clear history" }).click();
  await expect(page.locator(".recent-list")).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 650 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.locator(".mobile-buy button").click();
  const bag = page.getByRole("dialog", { name: "Shopping bag" });
  await bag.getByRole("button", { name: /Remove/ }).click();
  await expect(bag).toContainText("Your cart is empty");
  await page.keyboard.press("Escape");
  await expect(bag).not.toBeVisible();
  await expect(page).toHaveURL(/heavyweight-crew-tee$/);
});

test("campaign, mega menu and predictive search support keyboard navigation", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  const next = page.getByRole("button", {
    name: "Next collection",
    exact: true,
  });
  await next.click();
  await expect(
    page.getByRole("heading", { name: "Light Layers." }),
  ).toBeVisible();
  await next.press("ArrowRight");
  await expect(
    page.getByRole("heading", { name: "Easy Tailoring." }),
  ).toBeVisible();
  await next.click();
  await expect(
    page.getByRole("heading", { name: "Effortless Form." }),
  ).toBeVisible();
  const shop = page.getByRole("button", { name: "Shop", exact: true });
  await shop.click();
  const menu = page.getByRole("dialog", { name: "Menu" });
  await expect(
    menu.getByRole("link", { name: "Knitwear", exact: true }),
  ).toHaveAttribute("href", "/category/knitwear");
  await page.keyboard.press("Escape");
  await expect(shop).toBeFocused();
  await page.getByRole("button", { name: "Search", exact: true }).click();
  const input = page.getByRole("searchbox");
  await input.fill("noitemsxyz");
  await expect(page.getByText(/No matches/)).toBeVisible();
  await input.fill("tren");
  const match = page.locator(".search-picks a").first();
  await expect(match).toContainText("PKR 12,800.00");
  await input.press("ArrowDown");
  await expect(match).toBeFocused();
  await match.press("Enter");
  await expect(page).toHaveURL(/products\/belted-trench-coat/);
});
test("size chart switches units, keeps color and links to a paired piece", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto("/products/belted-trench-coat?sku=SLN-TR-ESPRESSO-L");
  await page.getByRole("button", { name: "Size guide" }).click();
  const chart = page.getByRole("dialog", { name: "Size guide" });
  await expect(chart).toContainText("Sample body measurements");
  await chart.getByRole("button", { name: "in", exact: true }).click();
  await expect(chart.getByRole("table")).toHaveAccessibleName(/inches/);
  expect(await chart.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
  await chart.getByRole("link", { name: "M", exact: true }).click();
  await expect(page).toHaveURL(/sku=SLN-TR-ESPRESSO-M$/);
  await expect(chart).toHaveCount(0);
  await page.locator(".pairings a").first().click();
  await expect(page).toHaveURL(/products\/ribbed-knit-sweater/);
});

test("sale timer, verified review gate and bundle discount reach COD checkout", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const sale = page.getByRole("region", { name: "Current offers" });
  await expect(sale.getByRole("timer").first()).toContainText("Ends in");
  await sale.getByRole("link", { name: "Belted Trench Coat" }).click();
  await expect(page.locator("#reviews")).toContainText(
    "No published reviews yet.",
  );
  await expect(page.locator("#reviews textarea")).toHaveCount(0);
  await page.getByRole("button", { name: "Add to cart", exact: true }).click();
  const bag = page.getByRole("dialog", { name: "Shopping bag" });
  await expect(bag.getByRole("progressbar")).toHaveAttribute(
    "value",
    "1280000",
  );
  await bag.getByRole("button", { name: "Continue shopping" }).click();
  await page.locator(".pairings a").first().click();
  await page.getByRole("button", { name: "Add to cart", exact: true }).click();
  await bag.getByRole("link", { name: "View bag" }).click();
  await page.getByRole("button", { name: "Apply PAIR15" }).click();
  await expect(page.getByText("PKR 16,405.00", { exact: true })).toBeVisible();
  await expect(page.getByText("You qualify for free delivery.")).toBeVisible();
  await page.getByRole("link", { name: "Cash on delivery checkout" }).click();
  await page.getByRole("button", { name: "Review order" }).click();
  await expect(page.getByText("PKR 16,405.00", { exact: true })).toBeVisible();
});
