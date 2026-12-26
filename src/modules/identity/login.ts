import { z } from "zod";
import { createHash } from "node:crypto";

const credentials = z.object({
  email: z.string().trim().max(254).pipe(z.email()),
  password: z.string().min(1).max(1024),
});

export function loginInput(form: FormData) {
  if (form.getAll("email").length !== 1 || form.getAll("password").length !== 1)
    return null;
  const result = credentials.safeParse({
    email: form.get("email"),
    password: form.get("password"),
  });
  return result.success ? result.data : null;
}

// Single-process preview only. Keep both the per-address and total windows bounded.
export function loginLimiter() {
  const attempts = new Map<string, number[]>();
  let total: number[] = [];
  return (email: string, now: number) => {
    const since = now - 60000;
    total = total.filter((time) => time > since);
    if (total.length >= 60) return false;
    for (const [key, times] of attempts) {
      if (times[times.length - 1] <= since) attempts.delete(key);
    }
    const key = createHash("sha256").update(email.toLowerCase()).digest("hex");
    const times = (attempts.get(key) ?? []).filter((time) => time > since);
    if (times.length >= 5) return false;
    attempts.set(key, [...times, now]);
    total.push(now);
    return true;
  };
}
