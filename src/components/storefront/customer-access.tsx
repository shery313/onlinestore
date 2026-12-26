import { Header } from "./header";
import Link from "next/link";
import { en } from "@/lib/en";
import { Submit } from "@/components/ui/submit";

export function CustomerAccess({
  title,
  children,
  dashboard = false,
}: {
  dashboard?: boolean;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <>
      <Header>
        <main
          className={dashboard ? "identity account-dashboard" : "identity"}
          id="main"
          tabIndex={-1}
        >
          <Link href="/">{en.home}</Link>
          <section>
            <h1>{title}</h1>
            {children}
          </section>
        </main>
      </Header>
    </>
  );
}

export function LoginForm({
  action,
  error,
}: {
  action: (form: FormData) => Promise<void>;
  error?: string;
}) {
  return (
    <>
      <p>{en.loginIntro}</p>
      <form action={action}>
        {error && <p role="alert">{error}</p>}
        <label>
          {en.email}
          <input
            type="email"
            name="email"
            autoComplete="username"
            maxLength={254}
            required
          />
        </label>
        <label>
          {en.password}
          <input
            type="password"
            name="password"
            autoComplete="current-password"
            maxLength={1024}
            required
          />
        </label>
        <Submit label={en.login} />
      </form>
    </>
  );
}
