import { defineConfig } from "@playwright/test";

const garments = process.env.GARMENTS_PREVIEW === "1";
const checkout = process.env.COD_PREVIEW === "1";
const baseURL = garments
  ? "http://127.0.0.1:3224"
  : checkout
    ? "http://127.0.0.1:3194"
    : "http://127.0.0.1:3180";

export default defineConfig({
  testDir: "./tests/e2e",
  reporter: [["list"], ["html", { open: "never" }]],
  use: { baseURL },
  webServer: {
    reuseExistingServer: garments && process.env.SOLEN_ATTACH === "1",
    command: garments
      ? "node tests/database/checkout-preview.mjs --garments"
      : checkout
        ? "node tests/database/checkout-preview.mjs"
        : "npm run start -- --hostname 127.0.0.1 --port 3180",
    url:
      !garments && checkout ? baseURL + "/products/fixture-product" : baseURL,
  },
});
