import { readFile, readdir } from "node:fs/promises";

import { PGlite } from "@electric-sql/pglite";
import { pgtap } from "@electric-sql/pglite-pgtap";
export const sql = (file) =>
  readFile(new URL("../../supabase/" + file, import.meta.url), "utf8");
export async function createFixture() {
  const db = new PGlite({ extensions: { pgtap } });
  try {
    // Synthetic identity context for policy checks only. No JWT verification.
    await db.exec(`
    create role anon nologin;
    create role authenticated nologin;
    create role service_role nologin bypassrls;
    -- Simulate read-only Storage metadata for publication tests.
    create schema storage;
    create table storage.objects(bucket_id text, name text, metadata jsonb, unique(bucket_id,name));
    insert into storage.objects(bucket_id,name,metadata)
      select 'product-media',repeat('b',32)||'/'||size||'.webp','{"mimetype":"image/webp"}'
      from unnest(array[160,640,1600]) size;
    create schema auth;
    create schema extensions;
    create table auth.users (id uuid primary key);
    create function auth.jwt() returns jsonb language sql stable as $$
      select nullif(current_setting('request.jwt.claims', true),'')::jsonb
    $$;
    create function auth.uid() returns uuid language sql stable as $$
      select (auth.jwt() ->> 'sub')::uuid
    $$;
    grant usage on schema public, auth, extensions to anon, authenticated, service_role;
    set search_path = public, extensions;
  `);
    for (const file of (
      await readdir(new URL("../../supabase/migrations/", import.meta.url))
    ).sort()) {
      if (!file.endsWith(".sql")) continue;
      const migration = await sql("migrations/" + file);
      if (migration.includes("create extension if not exists pgmq;")) {
        await db.exec(
          await readFile(
            new URL("./pgmq.fixture.sql", import.meta.url),
            "utf8",
          ),
        );
        console.log("PGlite using pgmq test substitute");
      }
      await db.exec(
        migration.replace("create extension if not exists pgmq;", ""),
      );
    }
    return db;
  } catch (error) {
    await db.close();
    throw error;
  }
}
