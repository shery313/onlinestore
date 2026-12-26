import { Dashboard } from "./dashboard";
import type { Snapshot } from "@/modules/analytics/dashboard";
import Link from "next/link";
import { Message } from "@/components/ui/message";
import { en } from "@/lib/en";
import { Submit } from "@/components/ui/submit";
import { staffLogin, staffLogout } from "@/app/admin/actions";

export function AdminShell({
  reviews,
  discounts,
  catalog,
  jobs,
  metrics,
  configured,
  approved,
  inventory,
  orders,
  cod,
  error,
}: {
  reviews?: boolean;
  discounts?: boolean;
  catalog?: boolean;
  jobs?: boolean;
  metrics: Snapshot | null;
  configured: boolean;
  approved: boolean;
  inventory: boolean;
  cod?: boolean;
  orders?: boolean;
  error?: string;
}) {
  return (
    <div className="staff">
      <nav>
        <strong>{en.staffArea}</strong>
        {approved && reviews && (
          <Link href="/admin/reviews">Review moderation</Link>
        )}
        {approved && discounts && (
          <Link href="/admin/discounts">Event discounts</Link>
        )}
        {approved && catalog && (
          <Link href="/admin/catalog">Product catalog</Link>
        )}{" "}
        {approved && orders && (
          <Link href="/admin/orders">{en.staffOrders}</Link>
        )}
        {approved && cod && <Link href="/admin/cod">{en.codTitle}</Link>}{" "}
        {approved && inventory && (
          <Link href="/admin/inventory">{en.inventory}</Link>
        )}
        {approved && jobs && <Link href="/admin/jobs">Background jobs</Link>}
        <Link href="/">{en.home}</Link>
        {approved && (
          <form action={staffLogout} className="w-full">
            <Submit label={en.logout} />
          </form>
        )}
      </nav>
      <main id="main" tabIndex={-1}>
        <h1>{approved ? "Operations dashboard" : en.admin}</h1>
        {error && <p role="alert">{error}</p>}
        {approved ? (
          <Dashboard metrics={metrics} />
        ) : (
          <section className="identity staff-card">
            <svg
              width="48"
              height="48"
              viewBox="0 0 48 48"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              aria-hidden="true"
            >
              <path d="M24 4 7 11v11q0 15 17 22 17-7 17-22V11Z" />
              <path d="m16 23 6 6 11-12" />
            </svg>
            <Message
              title={configured ? en.staffLogin : en.locked}
              text={configured ? en.staffIntro : en.detail}
            />
            {configured ? (
              <form action={staffLogin}>
                <label>
                  {en.email}
                  <input
                    type="email"
                    name="email"
                    autoComplete="username"
                    required
                    maxLength={254}
                  />
                </label>
                <label>
                  {en.password}
                  <input
                    type="password"
                    name="password"
                    autoComplete="current-password"
                    required
                    maxLength={1024}
                  />
                </label>
                <label>
                  {en.staffCode}
                  <input
                    name="code"
                    inputMode="numeric"
                    pattern="[0-9]{6}"
                    autoComplete="one-time-code"
                    required
                    maxLength={6}
                    placeholder="000000"
                  />
                </label>
                <Submit label={en.staffVerify} />
              </form>
            ) : (
              <Link href="/">{en.home}</Link>
            )}
            <p className="mt-5 text-sm">{en.staffOnly}</p>
          </section>
        )}
      </main>
    </div>
  );
}
