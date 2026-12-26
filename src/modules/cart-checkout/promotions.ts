import "server-only";
import { cache } from "react";
import { z } from "zod";
import { customerClient } from "@/lib/supabase/customer";
import { couponCode } from "./coupon";

const product = z.object({
  slug: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
  title: z.string(),
});
const board = z.object({
  threshold: z.int().positive().nullable(),
  offers: z
    .array(
      z
        .object({
          code: couponCode,
          amount: z.int().positive().nullable(),
          percent: z.int().min(1).max(99).nullable(),
          minimum: z.int().nonnegative(),
          ends: z.iso.datetime({ offset: true }),
          pair: z.union([z.tuple([]), z.tuple([product, product])]),
        })
        .refine((item) => (item.amount === null) !== (item.percent === null)),
    )
    .max(6),
});
export type PromotionBoard = z.infer<typeof board>;
export const promotions = cache(async () => {
  try {
    const db = customerClient({ getAll: () => [], setAll: () => {} })?.db;
    if (!db) return;
    const { data, error } = await db
      .rpc("promotion_board")
      .abortSignal(AbortSignal.timeout(1600))
      .retry(false);
    return error ? undefined : board.safeParse(data).data;
  } catch {
    return;
  }
});
