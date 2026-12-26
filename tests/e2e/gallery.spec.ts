import { expect, test } from "@playwright/test";

test("fixture gallery supports keyboard selection, SKU changes and missing images", async ({
  page,
}) => {
  test.skip(
    process.env.GALLERY_PREVIEW !== "1",
    "Requires isolated gallery preview on loopback",
  );
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 850 });
    await page.goto("http://127.0.0.1:3184/product?slug=fixture-product");
    await expect(page.getByAltText("Small sage tote")).toBeVisible();
    expect(
      await page.evaluate(() => document.body.scrollWidth),
    ).toBeLessThanOrEqual(width);
    const thumb = page.getByRole("button", { name: /Canvas pocket/ });
    await thumb.press("Enter");
    await expect(thumb).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByAltText("Canvas pocket stitching")).toBeVisible();
    await page.getByRole("link", { name: /Large/ }).click();
    await expect(page.getByAltText("Large terracotta tote")).toBeVisible();
  }
  await page.route("**/*.webp", (route) => route.abort());
  await page.reload();
  await expect(page.getByText("Image unavailable").first()).toBeVisible();
});
