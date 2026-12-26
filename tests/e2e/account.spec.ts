import { expect, test } from "@playwright/test";

test("guest cannot view queue health", async ({ page }) => {
  await page.goto("/admin/jobs");
  await expect(page).toHaveURL("/admin");
  await expect(
    page.getByRole("heading", { name: "Background jobs" }),
  ).toHaveCount(0);
});

test("guest cannot view catalog management", async ({ page }) => {
  await page.goto("/admin/catalog");
  await expect(page).toHaveURL("/admin");
  await expect(page.locator('input[name="handle"]')).toHaveCount(0);
});

test("guest cannot view order operations", async ({ page }) => {
  await page.goto(
    "/admin/inventory/item?variant=00000000-0000-4000-8000-000000000001",
  );
  await expect(page).toHaveURL("/admin");
  await expect(
    page.getByRole("heading", { name: "Operations dashboard" }),
  ).toHaveCount(0);
  await page.goto("/admin/cod");
  await expect(page).toHaveURL("/admin");
  await page.goto("/admin/orders");
  await expect(page).toHaveURL("/admin");
  await expect(page.locator('input[name="ref"]')).toHaveCount(0);
});

for (const path of [
  "/account/orders",
  "/account/orders/detail?reference=0123456789ABCDEF",
]) {
  test("guest redirected from " + path, async ({ page }) => {
    await page.goto(path);
    await expect(page).toHaveURL("/login");
  });
}

test("guests cannot access the staff inventory list", async ({ page }) => {
  await page.goto("/admin/inventory");
  await expect(page).toHaveURL("/admin");
  await expect(page.getByRole("table")).toHaveCount(0);
});

for (const path of ["/register", "/forgot-password"]) {
  test(`${path} keeps email actions disabled without configuration`, async ({
    page,
  }) => {
    test.skip(
      process.env.CUSTOMER_EMAIL_CODES === "enabled",
      "Requires disabled email delivery",
    );
    await page.goto(path);
    await expect(
      page.getByText("Email verification is currently unavailable."),
    ).toBeVisible();
    await expect(page.locator("input")).toHaveCount(0);
    await page.getByRole("link", { name: "Sign in" }).click();
    await expect(page).toHaveURL("/login");
  });
}

test("a guest cannot open a private account or choose a redirect", async ({
  page,
}) => {
  await page.goto("/account?next=https://example.invalid");
  await expect(page).toHaveURL("/login");
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Sign out" })).toHaveCount(0);
  await page.getByRole("link", { name: "Return to storefront" }).click();
  await expect(page).toHaveURL("/");
});

test("guest address requests reveal no saved details", async ({ page }) => {
  await page.goto("/account/addresses?page=2");
  await expect(page).toHaveURL("/login");
  await expect(page.locator('input[name="recipient_name"]')).toHaveCount(0);
});
