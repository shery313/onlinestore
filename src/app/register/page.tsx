import { EmailAccess } from "@/components/storefront/email-access";
import { en } from "@/lib/en";
export const dynamic = "force-dynamic";
export const metadata = { title: en.register };
export default function Page() {
  return <EmailAccess flow="register" />;
}
