import "server-only";
import { z } from "zod";
import { customerClient } from "@/lib/supabase/customer";
import { indexOrigin } from "./seo";

const batch = 500;
const rows = z
  .array(
    z.object({
      slug: z
        .string()
        .max(160)
        .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
    }),
  )
  .max(batch);
export async function sitemapUrls() {
  const base = indexOrigin();
  if (!base) return [];
  const db = customerClient({ getAll: () => [], setAll: () => {} })?.db;
  if (!db) return null;
  const urls = [base + "/"];
  // Use the existing anonymous RLS projections. Keyset pages avoid deep offsets.
  for (const table of ["categories", "products"] as const) {
    let cursor = "";
    for (;;) {
      const { data, error } = await db
        .from(table)
        .select("slug")
        .gt("slug", cursor)
        .order("slug")
        .limit(batch);
      const result = rows.safeParse(data);
      if (error || !result.success) return null;
      if (!result.data.length) break;
      const last = result.data.at(-1)!.slug;
      if (last === cursor || urls.length + result.data.length > 50000)
        return null;
      for (const { slug } of result.data)
        urls.push(
          base + (table === "categories" ? "/category/" : "/products/") + slug,
        );
      cursor = last;
      if (result.data.length < batch) break;
    }
  }
  return urls;
}
