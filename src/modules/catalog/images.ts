import "server-only";
import sharp from "sharp";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { authSettings } from "@/modules/identity/auth-settings";

const formats = { jpeg: /\.jpe?g$/i, png: /\.png$/i, webp: /\.webp$/i };
export async function renditions(file: File) {
  if (!file.size || file.size > 850 * 1024) return null;
  const bytes = Buffer.from(await file.arrayBuffer());
  const format =
    bytes.subarray(0, 3).toString("hex") === "ffd8ff"
      ? "jpeg"
      : bytes.subarray(0, 8).toString("hex") === "89504e470d0a1a0a"
        ? "png"
        : bytes.toString("latin1", 0, 4) === "RIFF" &&
            bytes.toString("latin1", 8, 12) === "WEBP"
          ? "webp"
          : null;
  if (
    !format ||
    !formats[format].test(file.name) ||
    file.type !== "image/" + format
  )
    return null;
  try {
    const source = sharp(bytes, {
      limitInputPixels: 16000000,
      failOn: "warning",
    });
    const info = await source.metadata();
    if (
      info.format !== format ||
      (info.pages ?? 1) !== 1 ||
      !info.width ||
      !info.height ||
      Math.max(info.width, info.height) > 8192
    )
      return null;
    const outputs = [];
    for (const width of [160, 640, 1600]) {
      const data = await source
        .clone()
        .rotate()
        .resize(width, width, { fit: "inside", withoutEnlargement: true })
        .webp({ quality: 84 })
        .toBuffer();
      if (data.length > 4194304) return null;
      outputs.push({ width, data });
    }
    return outputs;
  } catch {
    return null;
  }
}

// Only server-generated immutable paths and re-encoded bytes enter this privileged client.
export async function uploadImage(file: File) {
  const config = authSettings(process.env),
    key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!config || !key) return { error: "storage" } as const;
  const outputs = await renditions(file);
  if (!outputs) return { error: "file" } as const;
  const prefix = randomUUID().replaceAll("-", "");
  try {
    const bucket = createClient(config.url, key, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    }).storage.from("product-media");
    for (const { width, data } of outputs) {
      const { error } = await bucket.upload(
        prefix + "/" + width + ".webp",
        data,
        { upsert: false, contentType: "image/webp", cacheControl: "31536000" },
      );
      if (error) return { error: "storage" } as const;
    }
    return { key: prefix } as const;
  } catch {
    return { error: "storage" } as const;
  }
}
