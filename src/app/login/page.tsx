import {
  CustomerAccess,
  LoginForm,
} from "@/components/storefront/customer-access";
import { authSettings } from "@/modules/identity/auth-settings";
import { login } from "./actions";
import { en } from "@/lib/en";
import Link from "next/link";

export const dynamic = "force-dynamic";
export const metadata = { title: en.login };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const { error } = await searchParams;
  const message =
    error === "invalid" ||
    error === "limited" ||
    error === "unavailable" ||
    error === "rejected"
      ? en[error]
      : undefined;
  return (
    <CustomerAccess title={en.login}>
      {authSettings(process.env) ? (
        <>
          <LoginForm action={login} error={message} />
          {process.env.CUSTOMER_EMAIL_CODES === "enabled" && (
            <nav className="mt-4 flex flex-wrap justify-between gap-2">
              <Link href="/forgot-password">{en.forgot}</Link>
              <Link href="/register">{en.register}</Link>
            </nav>
          )}
        </>
      ) : (
        <p role="status">{en.unavailable}</p>
      )}
    </CustomerAccess>
  );
}
