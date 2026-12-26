import Link from "next/link";
import { authSettings } from "@/modules/identity/auth-settings";
import type { Flow } from "@/modules/identity/email-flow";
import { en } from "@/lib/en";
import { CustomerAccess } from "./customer-access";
import { EmailForm } from "./email-form";

export function EmailAccess({ flow }: { flow: Flow }) {
  const available =
    process.env.CUSTOMER_EMAIL_CODES === "enabled" && authSettings(process.env);
  return (
    <CustomerAccess title={en[flow]}>
      {available ? (
        <EmailForm flow={flow} />
      ) : (
        <p role="status">{en.emailDisabled}</p>
      )}
      <div>
        <Link href="/login">{en.login}</Link>
      </div>
    </CustomerAccess>
  );
}
