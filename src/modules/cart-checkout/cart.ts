import "server-only";
import { randomBytes, createHmac, timingSafeEqual } from "node:crypto";
import { cookies, headers } from "next/headers";
import { z } from "zod";
import { requestCustomer } from "../../lib/supabase/request";
import { currentCustomer } from "../identity/session";

const units = z
  .string()
  .regex(/^[1-9]\d?$/)
  .transform(Number);
const command = z.discriminatedUnion("operation", [
  z.object({
    operation: z.literal("add"),
    product_slug: z
      .string()
      .max(160)
      .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
    item_sku: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._/-]{0,79}$/),
    units,
  }),
  z.object({ operation: z.literal("update"), item_id: z.uuid(), units }),
  z.object({ operation: z.literal("remove"), item_id: z.uuid() }),
]);
const line = z.object({
  id: z.uuid(),
  quantity: z.int().min(1).max(99),
  price: z.int().nonnegative().nullable(),
  available: z.boolean(),
  title: z.string().nullable(),
  slug: z.string().nullable(),
  sku: z.string().nullable(),
  options: z.record(z.string(), z.unknown()).nullable(),
});
const result = z.union([
  z.object({ items: z.array(line).max(30) }),
  z.object({
    error: z.enum(["stock", "invalid", "full", "expired", "limited", "failed"]),
  }),
]);
type Result = z.infer<typeof result>;
const failed = { error: "failed" } as const;
const name = "store-cart";
const lifetime = 604800;

function sign(key: string, body: string) {
  return createHmac("sha256", key).update(body).digest("hex");
}
function verify(key: string, value: string) {
  if (!/^[0-9a-f]{64}\.\d{10}\.[0-9a-f]{64}$/.test(value)) return null;
  const [token, expires, signature] = value.split(".");
  if (Number(expires) <= Date.now() / 1000) return null;
  return timingSafeEqual(
    Buffer.from(signature),
    Buffer.from(sign(key, token + "." + expires)),
  )
    ? token
    : null;
}

export async function cart(form?: FormData): Promise<Result> {
  const client = await requestCustomer(form ? "write" : "read");
  if (!client) return failed;
  if (form && (await headers()).get("origin") !== client.appOrigin)
    return failed;
  const parsed = form ? command.safeParse(Object.fromEntries(form)) : null;
  if (parsed && !parsed.success) return { error: "invalid" };
  const action = parsed?.data ?? { operation: "read" };
  const session = await cartIdentity(client, action.operation === "add");
  if (!session) return failed;
  const { token } = session;
  if (!token && !session.signedIn)
    return form ? { error: "expired" } : { items: [] };
  const response = await client.db.rpc("shopping_cart", {
    ...action,
    guest_token: token,
  });
  if (response.error) return failed;
  const data = result.safeParse(response.data);
  return data.success ? data.data : failed;
}

export async function cartIdentity(
  client: NonNullable<Awaited<ReturnType<typeof requestCustomer>>>,
  create = false,
) {
  const jar = await cookies();
  const signedIn = jar
    .getAll()
    .some(({ name }) => /^store-customer(?:\.\d+)?$/.test(name));
  let token: string | null = null;
  if (signedIn) {
    if (!(await currentCustomer(client.auth))) return null;
  } else {
    const key = process.env.CART_SIGNING_SECRET;
    if (!key || key.length < 32) return null;
    token = verify(key, jar.get(name)?.value ?? "");
    if (!token && create) {
      token = randomBytes(32).toString("hex");
      const body = token + "." + (Math.floor(Date.now() / 1000) + lifetime);
      jar.set(name, body + "." + sign(key, body), {
        httpOnly: true,
        sameSite: "lax",
        secure: client.appOrigin.startsWith("https:"),
        path: "/",
        maxAge: lifetime,
      });
    }
  }
  return { signedIn, token };
}

export function subtotal(items: z.infer<typeof line>[]) {
  let total = 0;
  for (const item of items) {
    if (!item.available || item.price === null) return null;
    total += item.price * item.quantity;
    if (!Number.isSafeInteger(total)) return null;
  }
  return total;
}
