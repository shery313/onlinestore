import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Details } from "./details";

const pageSize = 5;
export function customerRecords(db: SupabaseClient, owner: string) {
  return {
    async profile() {
      const { data, error } = await db
        .from("profiles")
        .select("display_name,phone,updated_at")
        .eq("id", owner)
        .maybeSingle();
      return { data, failed: Boolean(error) };
    },
    async addresses(page: number) {
      const offset = (page - 1) * pageSize;
      const { data, error } = await db
        .from("customer_addresses")
        .select("id,recipient_name,phone,address_line,city,region,updated_at")
        .eq("customer_id", owner)
        .order("created_at", { ascending: false })
        .order("id")
        .range(offset, offset + pageSize);
      return {
        rows: data?.slice(0, pageSize) ?? [],
        more: (data?.length ?? 0) > pageSize,
        failed: !!error,
      };
    },
    async save(row: Details) {
      const result = await write(db, owner, row);
      if (result.error)
        return result.error.code === "23505" ? "stale" : "saveFailed";
      return result.data ? "saved" : "stale";
    },
  };
}

function write(db: SupabaseClient, owner: string, row: Details) {
  if (row.kind === "profile") {
    const fields = { display_name: row.display_name, phone: row.phone };
    const table = db.from("profiles");
    const query = row.version
      ? table.update(fields).eq("id", owner).eq("updated_at", row.version)
      : table.insert(fields);
    return query.select("id").maybeSingle();
  }
  const fields = {
    recipient_name: row.recipient_name,
    phone: row.phone,
    address_line: row.address_line,
    city: row.city,
    region: row.region,
  };
  const table = db.from("customer_addresses");
  const query = row.id
    ? table
        .update(fields)
        .eq("customer_id", owner)
        .eq("id", row.id)
        .eq("updated_at", row.version)
    : table.insert(fields);
  return query.select("id").maybeSingle();
}
