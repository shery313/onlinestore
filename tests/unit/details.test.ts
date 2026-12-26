import { test, expect } from "vitest";
import { parseDetails, addressPage } from "../../src/modules/customers/details";

function form(fields: Record<string, string | undefined>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields))
    if (value !== undefined) data.set(key, value);
  return data;
}
const profile = {
  kind: "profile",
  version: "",
  display_name: " Fixture ",
  phone: " ",
};
const address = {
  kind: "address",
  version: "",
  id: "",
  recipient_name: "Test",
  address_line: "Synthetic",
  city: "City",
  region: "Region",
  phone: "+000 000 0000",
};
test("normalizes profile without requiring a phone", () => {
  expect(parseDetails(form(profile))?.data).toEqual({
    ...profile,
    display_name: "Fixture",
    phone: null,
  });
});
test("rejects forged ownership, invalid versions and duplicate fields", () => {
  for (const extra of [
    { id: "x" },
    { customer_id: "x" },
    { role: "staff" },
    { version: "no" },
    { display_name: "  " },
  ]) {
    expect(parseDetails(form({ ...profile, ...extra }))?.success).toBe(false);
  }
  const data = form(profile);
  data.append("display_name", "x");
  expect(parseDetails(data)).toBeNull();
});
test("requires complete addresses with valid phones and matching edit identifiers", () => {
  expect(parseDetails(form(address))?.success).toBe(true);
  const id = "00000000-0000-4000-8000-000000000001";
  const version = "2026-12-25T12:30:01.123456+00:00";
  for (const extra of [
    { id },
    { version },
    { phone: "xyz" },
    { phone: "()----" },
    { city: " " },
    { address_line: "x".repeat(501) },
  ]) {
    expect(parseDetails(form({ ...address, ...extra }))?.success).toBe(false);
  }
  expect(parseDetails(form({ ...address, id, version }))?.success).toBe(true);
});
test("bounds page offsets", () => {
  for (const value of ["0", "-3", "100000", "2.5", ["2"], undefined])
    expect(addressPage(value)).toBe(1);
  expect(addressPage("2")).toBe(2);
});
