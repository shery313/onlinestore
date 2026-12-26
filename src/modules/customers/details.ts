import { z } from "zod";

const required = (limit: number) => z.string().trim().min(1).max(limit);
const phone = required(32)
  .regex(/^\+?[0-9 ()-]+$/)
  .refine((value) => /^[0-9]{7,15}$/.test(value.replace(/\D/g, "")));
const version = z.iso.datetime({ offset: true }).or(z.literal(""));
const profile = z.strictObject({
  kind: z.literal("profile"),
  version,
  display_name: required(120),
  phone: z
    .string()
    .trim()
    .pipe(z.union([phone, z.literal("")]))
    .transform((value) => value || null),
});
const address = z.strictObject({
  kind: z.literal("address"),
  version,
  id: z.uuid().or(z.literal("")),
  recipient_name: required(120),
  phone,
  address_line: required(500),
  city: required(120),
  region: required(120),
});
const input = z
  .discriminatedUnion("kind", [profile, address])
  .refine(
    (row) => row.kind === "profile" || Boolean(row.id) === Boolean(row.version),
  );
export type Details = z.infer<typeof input>;
export type SaveError = {
  message: "stale" | "saveFailed" | "invalidField";
  field?: string;
};

export function parseDetails(form: FormData) {
  const fields = new Map<string, FormDataEntryValue>();
  for (const [key, value] of form) {
    if (key.startsWith("$ACTION_")) continue;
    if (fields.has(key)) return null;
    fields.set(key, value);
  }
  return input.safeParse(Object.fromEntries(fields));
}

export function addressPage(value: unknown) {
  return typeof value === "string" && /^[1-9]\d{0,4}$/.test(value)
    ? Number(value)
    : 1;
}
