import "server-only";
import { cookies, headers } from "next/headers";
import { createHash } from "node:crypto";
import { z } from "zod";
import { currentCustomer } from "@/modules/identity/session";
import { requestCustomer } from "@/lib/supabase/request";
const sku = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._/-]{0,79}$/);
const rows = z
  .array(
    z.object({
      slot: z.int().min(1).max(30),
      variant_id: z.uuid(),
      product_variants: z.object({ sku }).nullable(),
    }),
  )
  .max(30);
const command = z.discriminatedUnion("op", [
  z.object({ op: z.literal("save"), sku }),
  z.object({ op: z.literal("remove"), id: z.uuid() }),
]);
export type Preference = { sku: string | null; id: string };
export type Preferences = { scope: string; items: Preference[] };
export async function preferences(
  input?: unknown,
  expectedScope?: string,
): Promise<Preferences | null> {
  const write = input !== undefined;
  const jar = await cookies();
  if (!jar.getAll().some(({ name }) => /^store-customer(?:\.\d+)?$/.test(name)))
    return write ? null : { scope: "guest", items: [] };
  const session = await requestCustomer(write ? "write" : "read");
  if (
    !session ||
    (write && (await headers()).get("origin") !== session.appOrigin)
  )
    return null;
  const user = await currentCustomer(session.auth);
  if (!user) return null;
  const scope = createHash("sha256")
    .update("recent:" + user.id)
    .digest("hex");
  if (write && expectedScope !== scope) return null;
  const { db } = session;
  async function read() {
    const { data, error } = await db
      .from("wishlists")
      .select("slot,variant_id,product_variants(sku)")
      .order("saved_at", { ascending: false })
      .limit(30);
    return error ? null : rows.safeParse(data).data;
  }
  let list = await read();
  if (!list) return null;
  if (write) {
    const parsed = command.safeParse(input);
    if (!parsed.success) return null;
    const cmd = parsed.data;
    if (cmd.op === "remove") {
      const { error } = await db
        .from("wishlists")
        .delete()
        .eq("variant_id", cmd.id);
      if (error) return null;
    } else if (!list.some((row) => row.product_variants?.sku === cmd.sku)) {
      if (list.length === 30) return null;
      const active = await db
        .from("product_variants")
        .select("id")
        .eq("sku", cmd.sku)
        .single();
      if (active.error || !active.data) return null;
      const used = new Set(list.map((row) => row.slot));
      let slot = 1;
      while (used.has(slot)) slot++;
      const { error } = await db
        .from("wishlists")
        .insert({ variant_id: active.data.id, slot });
      if (error) return null;
    }
    list = await read();
    if (!list) return null;
  }
  return {
    scope,
    items: list.map((row) => ({
      id: row.variant_id,
      sku: row.product_variants?.sku ?? null,
    })),
  };
}
