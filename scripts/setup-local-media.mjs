import { createClient } from "@supabase/supabase-js";

const url = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL || "about:blank");
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (
  !key ||
  url.protocol !== "http:" ||
  !["127.0.0.1", "[::1]"].includes(url.hostname) ||
  url.origin !== process.env.NEXT_PUBLIC_SUPABASE_URL
) {
  throw new Error(
    "Requires a local loopback Supabase HTTP origin and a local server key.",
  );
}
const { storage } = createClient(url.origin, key, {
  auth: {
    persistSession: false,
    autoRefreshToken: false,
    detectSessionInUrl: false,
  },
  global: {
    fetch: (input, init) => fetch(input, { ...init, redirect: "error" }),
  },
});
const name = "product-media";
const buckets = await storage.listBuckets();
if (buckets.error) throw new Error("Could not check local Storage.");
if (!buckets.data.some((bucket) => bucket.id === name)) {
  const result = await storage.createBucket(name, {
    public: true,
    fileSizeLimit: 4194304,
    allowedMimeTypes: ["image/webp"],
  });
  if (result.error)
    throw new Error("Could not create local product-media bucket.");
}
const { data, error } = await storage.getBucket(name);
if (
  error ||
  !data.public ||
  data.file_size_limit !== 4194304 ||
  data.allowed_mime_types?.length !== 1 ||
  data.allowed_mime_types[0] !== "image/webp"
)
  throw new Error(
    "Local product-media bucket settings differ. Review the bucket manually.",
  );
console.log(
  "Verified local product-media bucket. Check that client writes are denied by Storage RLS.",
);
