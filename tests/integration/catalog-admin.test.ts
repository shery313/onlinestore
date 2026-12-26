import sharp from "sharp";
import { beforeEach, expect, test, vi } from "vitest";
import { readCatalog, saveCatalog } from "../../src/modules/catalog/admin";
import { renditions } from "../../src/modules/catalog/images";
vi.mock("server-only", () => ({}));
const mocks = vi.hoisted(() => ({
  session: vi.fn(),
  grant: vi.fn(),
  rpc: vi.fn(),
  headers: vi.fn(),
}));
vi.mock("../../src/lib/supabase/request", () => ({
  requestSession: mocks.session,
}));
vi.mock("../../src/modules/identity/staff", () => ({
  hasStaffPermission: mocks.grant,
}));
vi.mock("next/headers", () => ({ headers: mocks.headers }));
const item = "00000000-0000-4000-8000-000000000005",
  revision = "2026-12-25T12:00:00+00:00";
function form() {
  const data = new FormData();
  for (const [key, value] of Object.entries({
    item,
    revision,
    operation: "variant",
    id: "",
    sku: "TEST",
    price: "100.05",
    active: "yes",
    options: "Size=S\nColour=Blue",
    weight: "",
    price_minor: "2",
    published_at: "forged",
  }))
    data.set(key, value);
  return data;
}
beforeEach(() => {
  vi.resetAllMocks();
  const origin = "https://store.example.invalid";
  mocks.session.mockResolvedValue({
    appOrigin: origin,
    db: { rpc: mocks.rpc },
  });
  mocks.headers.mockResolvedValue(new Headers({ origin }));
  mocks.grant.mockResolvedValue(true);
});
test("cross-origin and unauthorized submissions never reach the catalog", async () => {
  mocks.headers.mockResolvedValueOnce(new Headers());
  expect(await saveCatalog(form())).toBeNull();
  mocks.grant.mockImplementation((_, p) => p !== "catalog.manage");
  expect(await saveCatalog(form())).toBeNull();
  expect(await readCatalog({})).toBeNull();
  expect(mocks.rpc).not.toHaveBeenCalled();
});
test("variant price converted to paisa with an explicit payload", async () => {
  mocks.rpc.mockResolvedValue({ data: { item, result: "ok" } });
  expect(await saveCatalog(form())).toEqual({ item, result: "ok" });
  expect(mocks.rpc).toHaveBeenCalledWith("edit_product", {
    item,
    revision,
    operation: "variant",
    fields: {
      sku: "TEST",
      id: null,
      price: 10005,
      options: { Size: "S", Colour: "Blue" },
      weight: null,
      active: true,
    },
  });
});
test.each([
  ["price", "0.001"],
  ["price", "90071992547409.92"],
  ["options", "Size=S\nSize=M"],
  ["sku", "bad sku"],
  ["revision", "today"],
])("reject malformed %s", async (k, v) => {
  const f = form();
  f.set(k, v);
  expect(await saveCatalog(f)).toMatchObject({ result: "invalid" });
  expect(mocks.rpc).not.toHaveBeenCalled();
});
test("staff list is bounded and detail must match requested id", async () => {
  mocks.rpc.mockResolvedValue({ data: { categories: [], rows: [] } });
  expect(await readCatalog({ page: "2" })).toMatchObject({ page: 2 });
  expect(mocks.rpc).toHaveBeenCalledWith("staff_catalog", {
    item: null,
    page_no: 2,
  });
  expect(await readCatalog({ item })).toBe("failed");
});
test("WebP renditions strip metadata and keep proportions", async () => {
  const input = await sharp({
    create: { width: 1800, height: 900, channels: 3, background: "red" },
  })
    .withMetadata()
    .png()
    .toBuffer();
  const file = new File([new Uint8Array(input)], "example.png", {
    type: "image/png",
  });
  const images = await renditions(file);
  expect(images?.length).toBe(3);
  for (const { width, data } of images ?? []) {
    const meta = await sharp(data).metadata();
    expect(meta.format).toBe("webp");
    expect(meta.width).toBe(width);
    expect(meta.height).toBe(width / 2);
    expect(meta.exif).toBeUndefined();
  }
});
test("reject active content, oversized files, format mismatches and corrupt input", async () => {
  const png = new Uint8Array(
    await sharp({
      create: { width: 20, height: 20, channels: 3, background: "red" },
    })
      .png()
      .toBuffer(),
  );
  for (const file of [
    new File(["<svg/>"], "photo.png", { type: "image/png" }),
    new File([new Uint8Array(900000)], "photo.png", { type: "image/png" }),
    new File([png], "photo.jpg", { type: "image/jpeg" }),
    new File([png], "photo.html", { type: "image/png" }),
    new File([png.slice(0, 12)], "photo.png", { type: "image/png" }),
  ])
    expect(await renditions(file)).toBeNull();
});
