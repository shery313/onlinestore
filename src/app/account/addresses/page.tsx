import Link from "next/link";
import { CustomerAccess } from "@/components/storefront/customer-access";
import { DetailsForm } from "@/components/storefront/details-form";
import { en } from "@/lib/en";
import { requireCustomer } from "@/modules/customers/access";
import { addressPage } from "@/modules/customers/details";

export const dynamic = "force-dynamic";
export const metadata = { title: en.addresses };

export default async function Addresses({
  searchParams,
}: PageProps<"/account/addresses">) {
  const { records } = await requireCustomer("read");
  const params = await searchParams;
  const page = addressPage(params.page);
  const profile = await records.profile();
  const list = profile.data ? await records.addresses(page) : null;
  return (
    <CustomerAccess title={en.addresses}>
      <Link href="/account">{en.account}</Link>
      {profile.failed || list?.failed ? (
        <p role="alert">
          {en.loadFailed} <a href="/account/addresses">{en.retry}</a>
        </p>
      ) : !list ? (
        <p>{en.profileFirst}</p>
      ) : (
        <>
          {params.saved === "1" && <p role="status">{en.saved}</p>}
          {list.rows.length === 0 && <p>{en.noAddresses}</p>}
          {list.rows.map(({ updated_at, ...row }) => (
            <article className="my-6" key={row.id}>
              <h2>{row.recipient_name}</h2>
              <p className="whitespace-pre-line">{row.address_line}</p>
              <p>
                {row.city}, {row.region}
              </p>
              <p>{row.phone}</p>
              <details key={updated_at}>
                <summary>
                  {en.editAddress} · {row.city}
                </summary>
                <DetailsForm
                  initial={{ kind: "address", version: updated_at, ...row }}
                />
              </details>
            </article>
          ))}
          <nav className="flex justify-between gap-4">
            {page > 1 && (
              <Link href={"/account/addresses?page=" + (page - 1)}>
                {en.previous}
              </Link>
            )}
            {list.more && (
              <Link href={"/account/addresses?page=" + (page + 1)}>
                {en.next}
              </Link>
            )}
          </nav>
          <details
            key={list.rows[0]?.id ?? "empty"}
            open={list.rows.length === 0}
          >
            <summary>{en.addAddress}</summary>
            <DetailsForm
              initial={{
                kind: "address",
                id: "",
                version: "",
                recipient_name: "",
                phone: profile.data?.phone ?? "",
                address_line: "",
                city: "",
                region: "",
              }}
            />
          </details>
        </>
      )}
    </CustomerAccess>
  );
}
