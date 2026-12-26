import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { loginLimiter } from "./login";

export type Flow = "register" | "recover";
type Provider = Pick<
  SupabaseClient["auth"],
  "signUp" | "resetPasswordForEmail" | "verifyOtp" | "updateUser" | "signOut"
>;
const emailSchema = z.string().trim().max(254).pipe(z.email());
const codeSchema = z
  .string()
  .trim()
  .regex(/^[0-9]{6,10}$/);
const passwordSchema = z.string().min(12).max(128);

function field(form: FormData, key: string) {
  const values = form.getAll(key);
  return values.length === 1 ? values[0] : null;
}

export function createEmailFlow() {
  const requests = loginLimiter();
  const verifications = loginLimiter();
  return async function submit(
    flow: Flow,
    form: FormData,
    origin: string | null,
    appOrigin: string,
    auth: Provider,
  ) {
    if (
      !origin ||
      origin !== appOrigin ||
      (flow !== "register" && flow !== "recover")
    )
      return "blocked";
    const stage = field(form, "stage");
    if (stage !== "request" && stage !== "verify") return "blocked";
    const address = emailSchema.safeParse(field(form, "email"));
    if (!address.success) return "badEmail";
    const email = address.data;
    const password = passwordSchema.safeParse(field(form, "password"));
    if (
      ((flow === "register" && stage === "request") ||
        (flow === "recover" && stage === "verify")) &&
      !password.success
    )
      return "badPassword";
    try {
      if (stage === "request") {
        if (!requests(email, Date.now())) return "limited";
        const response =
          flow === "register" && password.success
            ? await auth.signUp({ email, password: password.data })
            : await auth.resetPasswordForEmail(email);
        if (
          response.data &&
          "session" in response.data &&
          response.data.session
        ) {
          await auth.signOut({ scope: "local" });
          return "sent";
        }
        // Never expose whether an email is registered.
        if (
          response.error &&
          (!response.error.status || response.error.status >= 500)
        )
          return "blocked";
        return "sent";
      }
      const code = codeSchema.safeParse(field(form, "code"));
      if (!code.success) return "badCode";
      if (!verifications(email, Date.now())) return "limited";
      const { data, error } = await auth.verifyOtp({
        email,
        token: code.data,
        type: flow === "register" ? "signup" : "recovery",
      });
      if (error || !data.session) return "badCode";
      let outcome:
        | "badCode"
        | "confirmed"
        | "resetFailed"
        | "changed"
        | "revocationFailed" = "badCode";
      try {
        if (
          !data.user?.id ||
          data.user.email?.toLowerCase() !== email.toLowerCase() ||
          data.user.id !== data.session.user.id
        )
          return "badCode";
        if (flow === "register") outcome = "confirmed";
        else if (password.success) {
          const update = await auth.updateUser({ password: password.data });
          outcome =
            update.error || update.data.user?.id !== data.user.id
              ? "resetFailed"
              : "changed";
        }
      } finally {
        const revoked = await auth
          .signOut({ scope: outcome === "changed" ? "global" : "local" })
          .then(
            ({ error }) => !error,
            () => false,
          );
        if (!revoked && outcome === "changed") outcome = "revocationFailed";
      }
      return outcome;
    } catch {
      return "blocked";
    }
  };
}
export const emailFlow = createEmailFlow();
export type Outcome = Awaited<ReturnType<typeof emailFlow>>;
