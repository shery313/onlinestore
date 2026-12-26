import { z } from "zod";

const origin = z.string().refine((value) => {
  if (!URL.canParse(value)) return false;
  const url = new URL(value);
  return (
    value === url.origin &&
    (url.protocol === "https:" ||
      (url.protocol === "http:" &&
        ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)))
  );
});
const settings = z.object({
  appOrigin: origin,
  url: origin,
  publishableKey: z.string().regex(/^sb_publishable_[a-zA-Z0-9_-]+$/),
});

export function authSettings(env: Record<string, string | undefined>) {
  const result = settings.safeParse({
    appOrigin: env.APP_BASE_URL,
    url: env.NEXT_PUBLIC_SUPABASE_URL,
    publishableKey: env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  });
  return result.success ? result.data : null;
}
