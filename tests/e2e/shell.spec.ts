import { expect, test } from "@playwright/test";

for (const width of [320, 360, 390, 430, 768, 1280, 1440]) {
  test(`shells at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    for (const [path, title] of [
      ["/", "Effortless Form."],
      ["/admin", /^(Staff access is locked|Staff sign-in)$/],
    ] as const) {
      const response = await page.goto(path);
      expect(response?.status()).toBe(200);
      if (path === "/admin") {
        const cache = await response?.headerValue("cache-control");
        expect(cache).toContain("private");
        expect(cache).toContain("no-store");
        await expect(page.getByText("Staff access verified")).toHaveCount(0);
      }
      await expect(page.getByRole("heading", { name: title })).toBeVisible();
      const size = await page.evaluate(() => document.body.scrollWidth);
      expect(size).toBeLessThanOrEqual(width);
      await page.keyboard.press("Tab");
      await page.keyboard.press("Enter");
      await expect(page.getByRole("main")).toBeFocused();
    }
  });
}

test("missing page returns home", async ({ page }) => {
  const response = await page.goto("/missing-page");
  expect(response?.status()).toBe(404);
  await page.getByRole("link", { name: "Return to storefront" }).click();
  await expect(page.getByText("Effortless Form.")).toBeVisible();
});

test("offline notice clears when connectivity returns", async ({
  page,
  context,
}) => {
  await page.goto("/");
  const notice = page.getByRole("status").filter({ hasText: "offline" });
  await context.setOffline(true);
  try {
    await expect(notice).toBeVisible();
    await expect(notice.getByRole("button", { name: "Reload" })).toBeVisible();
  } finally {
    await context.setOffline(false);
  }
  await expect(notice).toHaveCount(0);
});

test("mobile SOLEN navigation, lookbook and search", async ({ page }) => {
  test.skip(
    process.env.GARMENTS_PREVIEW === "1" || process.env.COD_PREVIEW === "1",
    "This lookbook has no configured catalog",
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Effortless Form." }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Open menu" }).click();
  const menu = page.getByRole("dialog", { name: "Menu" });
  await menu.getByRole("link", { name: "Women", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Women" })).toBeVisible();
  await page.getByRole("button", { name: "Outerwear", exact: true }).click();
  const lookbook = page.getByRole("dialog", { name: "Lookbook" });
  await expect(
    lookbook.getByRole("link", { name: "Shop this look" }),
  ).toHaveCount(0);
  await expect(
    lookbook.getByRole("heading", { name: "Belted Trench Coat" }),
  ).toBeVisible();
  await lookbook.getByRole("button", { name: /Next/ }).click();
  await expect(
    lookbook.getByRole("heading", { name: "Ribbed Knit Sweater" }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("button", { name: "Outerwear", exact: true }),
  ).toBeFocused();
  await page.getByRole("button", { name: "Search", exact: true }).click();
  const input = page.getByRole("searchbox");
  await expect(input).toBeFocused();
  await input.fill("linen");
  await input.press("Enter");
  await expect(page).toHaveURL(/#piece-Tailoring$/);
  await expect(page.locator("#piece-Tailoring")).toBeInViewport();
  await expect(page.getByRole("button", { name: "Add to bag" })).toHaveCount(0);
  await page.locator("#story summary").click();
  await expect(page.getByText(/SOLEN begins/)).toBeVisible();
});
