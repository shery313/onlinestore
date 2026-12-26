import { loginInput, loginLimiter } from "./login";

type PasswordAuth = {
  signInWithPassword(credentials: {
    email: string;
    password: string;
  }): Promise<{
    data: { session: unknown; user: { id: string } | null };
    error: unknown;
  }>;
};

export function createSignIn(allow = loginLimiter()) {
  return async (
    form: FormData,
    origin: string | null,
    appOrigin: string,
    auth: PasswordAuth,
  ) => {
    if (!origin || origin !== appOrigin) return "rejected";
    const credentials = loginInput(form);
    if (!credentials) return "invalid";
    if (!allow(credentials.email, Date.now())) return "limited";
    try {
      const { data, error } = await auth.signInWithPassword(credentials);
      if (error || !data.session || !data.user?.id) return "rejected";
      return "signed-in";
    } catch {
      return "unavailable";
    }
  };
}

export const signIn = createSignIn();
