import { expect, test } from "vitest";
import { authSettings } from "../../src/modules/identity/auth-settings";

const config = {
  APP_BASE_URL: "http://localhost:3000",
  NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321",
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_synthetic",
};
test("accepts a local auth origin and HTTPS endpoints", () => {
  expect(authSettings(config)?.appOrigin).toBe(config.APP_BASE_URL);
  expect(
    authSettings({
      ...config,
      NEXT_PUBLIC_SUPABASE_URL: "https://auth.example.invalid",
    })?.url,
  ).toBe("https://auth.example.invalid");
});
test("fails closed on absent keys, private keys and unsafe origins", () => {
  expect(authSettings({})).toBeNull();
  for (const key of ["", "sb_secret_synthetic", "invalid"])
    expect(
      authSettings({ ...config, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: key }),
    ).toBeNull();
  for (const url of [
    "http://auth.example.invalid",
    "https://example.invalid/path",
    "https://user@example.invalid",
    "https://example.invalid?x=1",
    "invalid",
  ]) {
    expect(
      authSettings({ ...config, NEXT_PUBLIC_SUPABASE_URL: url }),
    ).toBeNull();
    expect(authSettings({ ...config, APP_BASE_URL: url })).toBeNull();
  }
});
