import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { createSignIn } from "./sign-in";

const passwordStep = createSignIn();
const otp = z.string().regex(/^[0-9]{6}$/);

export async function hasStaffPermission(
  db: SupabaseClient,
  permission: string,
) {
  try {
    const { data, error } = await db.auth.getUser();
    if (error || !data.user?.id || data.user.is_anonymous) return false;
    // Postgres checks the signed JWT's aal and current membership on each query.
    const grants = await db
      .from("staff_permissions")
      .select("permission")
      .eq("permission", permission)
      .limit(1);
    return !grants.error && grants.data?.[0]?.permission === permission;
  } catch {
    return false;
  }
}

export async function authenticateStaff(
  db: SupabaseClient,
  form: FormData,
  origin: string | null,
  appOrigin: string,
) {
  const token = otp.safeParse(form.get("code"));
  if (!token.success || form.getAll("code").length !== 1) return "rejected";
  const result = await passwordStep(form, origin, appOrigin, db.auth);
  if (result !== "signed-in")
    return result === "limited" ? "limited" : "rejected";
  let approved = false;
  try {
    const { data, error } = await db.auth.getUser();
    const factor = data.user?.factors?.find(
      (f) => f.factor_type === "totp" && f.status === "verified",
    );
    if (error || !factor || data.user?.is_anonymous) return "rejected";
    const verified = await db.auth.mfa.challengeAndVerify({
      factorId: factor.id,
      code: token.data,
    });
    if (verified.error || !verified.data?.access_token) return "rejected";
    approved = await hasStaffPermission(db, "admin.access");
    return approved ? "granted" : "rejected";
  } catch {
    return "rejected";
  } finally {
    if (!approved)
      await db.auth.signOut({ scope: "local" }).catch(() => undefined);
  }
}
