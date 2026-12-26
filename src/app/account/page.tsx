import Link from "next/link";
import { logout } from "@/app/login/actions";
import { CustomerAccess } from "@/components/storefront/customer-access";
import { Submit } from "@/components/ui/submit";
import { en } from "@/lib/en";
import { requireCustomer } from "@/modules/customers/access";
import { DetailsForm } from "@/components/storefront/details-form";
import { RecentOrders } from "@/components/storefront/recent-orders";
import "./dashboard.css";

export const dynamic = "force-dynamic";

export const metadata = { title: en.account };

export default async function AccountPage({
  searchParams,
}: PageProps<"/account">) {
  const { user, records, orders } = await requireCustomer("read");
  const [{ data, failed }, recent, { error, saved }] = await Promise.all([
    records.profile().catch(() => ({ data: null, failed: true })),
    orders.recent().catch(() => null),
    searchParams,
  ]);
  return (
    <CustomerAccess title={en.account} dashboard>
      <p>
        {en.signedIn} <bdi>{user.email}</bdi>
      </p>
      <nav aria-label={en.account} className="account-links">
        <Link href="/account/orders">{en.orders}</Link>
        <Link href="/account/addresses">{en.addresses}</Link>
        <a href="#contact">{en.profile}</a>
      </nav>
      <div className="account-columns">
        <RecentOrders rows={recent} />
        <div>
          <h2 id="contact" tabIndex={-1}>
            {en.profile}
          </h2>
          {failed ? (
            <p role="alert">
              {en.loadFailed} <a href="/account">{en.retry}</a>
            </p>
          ) : (
            <>
              {saved === "1" && <p role="status">{en.saved}</p>}
              <DetailsForm
                key={data?.updated_at ?? "new"}
                initial={{
                  kind: "profile",
                  version: data?.updated_at ?? "",
                  display_name: data?.display_name ?? "",
                  phone: data?.phone ?? null,
                }}
              />
            </>
          )}
        </div>
      </div>
      <form action={logout} className="account-logout">
        {error === "logout" && <p role="alert">{en.logoutFailed}</p>}
        <Submit label={en.logout} />
      </form>
    </CustomerAccess>
  );
}
