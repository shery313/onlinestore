type SessionReader = {
  getUser(): Promise<{
    data: {
      user: { id: string; email?: string; is_anonymous?: boolean } | null;
    };
    error: unknown;
  }>;
};

export async function currentCustomer(auth: SessionReader) {
  try {
    const { data, error } = await auth.getUser();
    const user = data.user;
    if (error || !user?.id || !user.email || user.is_anonymous) return null;
    return { id: user.id, email: user.email };
  } catch {
    return null;
  }
}

export async function endSession(
  auth: SessionReader & {
    signOut(options: { scope: "local" }): Promise<{ error: unknown }>;
  },
  origin: string | null,
  appOrigin: string,
) {
  if (!origin || origin !== appOrigin || !(await currentCustomer(auth)))
    return false;
  try {
    return !(await auth.signOut({ scope: "local" })).error;
  } catch {
    return false;
  }
}
