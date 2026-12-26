import "server-only";
import { z } from "zod";
import { orderAccess, orderReference } from "./fulfillment";
import { hasStaffPermission } from "@/modules/identity/staff";

const step = z.enum(["collected_by_courier", "remitted_to_store"]);
const status = z.enum(["pending_collection", ...step.options]);
const money = z.int().nonnegative();
const total = z
  .string()
  .regex(/^\d+$/)
  .transform((v) => BigInt(v));
const time = z.iso.datetime({ offset: true });
const report = z.object({
  pending: total,
  collected: total,
  outstanding: total,
  remitted: total,
  rows: z
    .array(
      z.object({
        order_number: orderReference,
        total_minor: money,
        status,
        mismatch: z.boolean(),
        collection_ref: z.string().nullable(),
        remittance_ref: z.string().nullable(),
        collected_at: time.nullable(),
        remitted_at: time.nullable(),
        exception: z
          .object({
            amount: money,
            reference: z.string(),
            stage: step,
            at: time,
          })
          .nullable(),
      }),
    )
    .max(21),
});
export async function codReport(
  input: Record<string, string | string[] | undefined>,
) {
  const db = await orderAccess("read");
  if (!db || !(await hasStaffPermission(db, "cod.read"))) return null;
  const query = z
    .object({
      ref: orderReference.or(z.literal("")).default(""),
      state: z.enum(["", "mismatch", ...status.options]).default(""),
      page: z
        .string()
        .regex(/^[1-9]\d{0,4}$/)
        .default("1"),
    })
    .safeParse(input);
  if (!query.success) return "invalid";
  const { ref, state, page } = query.data;
  const { data, error } = await db.rpc("cod_report", {
    ref: ref || null,
    state_filter: state || null,
    page_no: Number(page),
  });
  const parsed = report.safeParse(data);
  if (error || !parsed.success) return "failed";
  return {
    ...parsed.data,
    ref,
    state,
    page: Number(page),
    canWrite: await hasStaffPermission(db, "cod.reconcile"),
  };
}
const entry = z.object({
  ref: orderReference,
  step: step,
  evidence: z
    .string()
    .trim()
    .min(1)
    .max(160)
    .refine((v) => !/\p{Cc}/u.test(v)),
  amount: z
    .string()
    .regex(/^\d{1,14}(\.\d{1,2})?$/)
    .transform((v) => {
      const [whole, fraction = ""] = v.split(".");
      return Number(whole + fraction.padEnd(2, "0"));
    })
    .pipe(money),
});
export async function recordCod(form: FormData) {
  const db = await orderAccess("write");
  if (
    !db ||
    !(await hasStaffPermission(db, "cod.read")) ||
    !(await hasStaffPermission(db, "cod.reconcile"))
  )
    return null;
  const parsed = entry.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { result: "invalid", ref: "" };
  const { ref, step, amount, evidence } = parsed.data;
  const { data, error } = await db.rpc("record_cod", {
    ref,
    step_name: step,
    reported: amount,
    evidence,
  });
  const result = z.enum(["ok", "stale", "invalid", "mismatch"]).safeParse(data);
  return { ref, result: error || !result.success ? "failed" : result.data };
}
