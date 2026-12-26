import "server-only";
import { z } from "zod";
import { hasStaffPermission } from "@/modules/identity/staff";
import { orderAccess, orderReference } from "./fulfillment";

const sku = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._/-]{0,79}$/);
const note = z.string().trim().min(1).max(260);
const outcome = z.object({
  accepted: z.record(sku, z.int().nonnegative()),
  note,
  at: z.iso.datetime({ offset: true }),
});
async function canInspect(
  db: NonNullable<Awaited<ReturnType<typeof orderAccess>>>,
) {
  return (
    (await hasStaffPermission(db, "orders.fulfill")) &&
    (await hasStaffPermission(db, "inventory.restore"))
  );
}
export async function readInspection(ref: string) {
  const db = await orderAccess("read");
  if (!db) return "failed";
  const { data, error } = await db.rpc("return_result", { ref });
  if (error) return "failed";
  if (data === null) return (await canInspect(db)) ? "ready" : "restricted";
  const result = outcome.safeParse(data);
  return result.success ? result.data : "failed";
}
export async function inspectReturn(form: FormData) {
  const db = await orderAccess("write");
  if (!db || !(await canInspect(db))) return null;
  const ref = orderReference.safeParse(form.get("ref"));
  if (!ref.success) return { ref: "", error: true };
  const lines = Array.from(form)
    .filter(([key]) => key.startsWith("accept:"))
    .map(([key, value]) => [key.slice(7), value]);
  const parsed = z
    .object({
      received: z.literal("yes"),
      note,
      lines: z
        .array(
          z.tuple([
            sku,
            z
              .string()
              .regex(/^(0|[1-9]\d{0,9})$/)
              .transform(Number)
              .pipe(z.int().max(2147483647)),
          ]),
        )
        .min(1)
        .max(200),
    })
    .safeParse({
      received: form.get("received"),
      note: form.get("note"),
      lines,
    });
  if (
    !parsed.success ||
    new Set(lines.map(([key]) => key)).size !== lines.length
  )
    return { ref: ref.data, error: true };
  const { data, error } = await db.rpc("inspect_return", {
    ref: ref.data,
    received: true,
    reason_note: parsed.data.note,
    quantities: Object.fromEntries(parsed.data.lines),
  });
  return { ref: ref.data, error: Boolean(error) || data !== "ok" };
}
