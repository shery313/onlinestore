import { test, expect } from "@playwright/test";

test("guest cart keeps a valid quantity and isolates another browser", async ({
  page,
  browser,
}) => {
  test.skip(
    process.env.CART_PREVIEW !== "1",
    "Requires local catalog fixture with six small units",
  );
  const base = "http://127.0.0.1:3188";
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto(base + "/product?slug=fixture-product");
  await page.getByRole("spinbutton").fill("2");
  await page.getByRole("button", { name: "Add to cart" }).click();
  await page
    .getByRole("dialog", { name: "Shopping bag" })
    .getByRole("link", { name: "View bag" })
    .click();
  await expect(page).toHaveURL(base + "/cart");
  await page.reload();
  await expect(page.locator("section").getByText("PKR 3,000.00")).toBeVisible();
  expect(
    await page.evaluate(() => document.body.scrollWidth),
  ).toBeLessThanOrEqual(320);
  const other = await browser.newPage();
  try {
    await other.goto(base + "/cart");
    await expect(other.getByText("Your cart is empty")).toBeVisible();
  } finally {
    await other.close();
  }
  for (const n of ["4", "7"]) {
    await page.getByRole("spinbutton").fill(n);
    await page.getByRole("button", { name: "Update quantity" }).click();
    if (n === "7") await expect(page.getByRole("alert")).toContainText("stock");
    await expect(
      page.locator("section").getByText("PKR 6,000.00"),
    ).toBeVisible();
  }
  await page.getByRole("button", { name: "Remove" }).click();
  await expect(page.getByText("Your cart is empty")).toBeVisible();
});
