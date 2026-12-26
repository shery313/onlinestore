import { promotions } from "@/modules/cart-checkout/promotions";
import Link from "next/link";
import { redirect } from "next/navigation";
import { schedule } from "@/modules/cart-checkout/discounts";
import { formatPKR } from "@/lib/money";
import { Submit } from "@/components/ui/submit";
import { save } from "./actions";
export const metadata = { title: "Event discounts" };
const notices = new Map([
  ["ok", "Schedule updated."],
  ["duplicate", "That code already exists. Choose a new one."],
  [
    "invalid",
    "Check the code, values and dates. The end must be in the future and after the start. Use 1 to 99 percent or a fixed amount below minimum spend. For bundles enter two different published product slugs.",
  ],
  ["failed", "Could not confirm the change. Refresh before retrying."],
  ["stale", "This offer is no longer available."],
]);
const date = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Karachi",
  dateStyle: "medium",
  timeStyle: "short",
});
export default async function Discounts({
  searchParams,
}: PageProps<"/admin/discounts">) {
  const q = await searchParams;
  const page =
    typeof q.page === "string" && /^[1-9]\d{0,4}$/.test(q.page)
      ? Number(q.page)
      : 1;
  const items = await schedule(page);
  if (!items) redirect("/admin");
  const board = await promotions();
  const notice = typeof q.result === "string" && notices.get(q.result);
  return (
    <div className="staff">
      <nav>
        <Link href="/admin">Dashboard</Link>
        <strong>Event discounts</strong>
      </nav>
      <main id="main" tabIndex={-1} className="identity catalog-admin">
        <h1>Event discounts</h1>
        <p>
          Publish a code for a sale or holiday. All times are Pakistan time
          (UTC+5). Customers apply one code before shipping. A bundle unlocks
          one order discount when both products are in the bag. The latest six
          active offers appear on the homepage.
        </p>
        {notice && (
          <p role={q.result === "ok" ? "status" : "alert"}>{notice}</p>
        )}
        {items === "failed" ? (
          <p role="alert">
            Schedule unavailable. <Link href="/admin/discounts">Retry</Link>
          </p>
        ) : (
          <>
            <form action={save}>
              <h2>New public offer</h2>
              <input type="hidden" name="op" value="schedule" />
              <label>
                Coupon code
                <input
                  required
                  name="token"
                  placeholder="EID500"
                  pattern="[A-Za-z0-9][A-Za-z0-9_\-]{2,31}"
                  minLength={3}
                  maxLength={32}
                />
              </label>
              <p>
                Use 3 to 32 letters, digits, underscores or hyphens. Start with
                a letter or digit.
              </p>
              <div className="grid gap-4 sm:grid-cols-2">
                <label>
                  Discount type
                  <select name="kind" defaultValue="fixed">
                    <option value="fixed">Fixed PKR</option>
                    <option value="percentage">Percentage</option>
                  </select>
                </label>
                <label>
                  Discount value (whole PKR or 1 to 99 percent)
                  <input
                    required
                    type="number"
                    name="amount"
                    min={1}
                    max={99999999}
                  />
                </label>
                <label>
                  Minimum spend (PKR)
                  <input
                    required
                    type="number"
                    name="minimum"
                    min={1}
                    max={999999999}
                  />
                </label>
                <label>
                  First bundle product slug (optional)
                  <input name="first_slug" maxLength={160} />
                </label>
                <label>
                  Second bundle product slug (optional)
                  <input name="second_slug" maxLength={160} />
                </label>
                <label>
                  Starts (PKT)
                  <input required type="datetime-local" name="begins" />
                </label>
                <label>
                  Ends (PKT)
                  <input required type="datetime-local" name="expires" />
                </label>
                <label>
                  Total redemptions allowed
                  <input
                    required
                    type="number"
                    name="cap"
                    min={1}
                    max={1000000}
                  />
                </label>
              </div>
              <p>
                Offers starting in the past go live immediately. To change a
                published offer, stop it and create a new code.
              </p>
              <Submit label="Publish offer" />
            </form>
            <form action={save}>
              <h2>Free delivery</h2>
              <input type="hidden" name="op" value="delivery" />
              <p>
                Applies to every supported delivery area after discounts. The
                customer still needs an eligible address.
              </p>
              {board ? (
                <>
                  <label>
                    Minimum after discounts (whole PKR)
                    <input
                      name="threshold"
                      type="number"
                      min={1}
                      max={999999999}
                      defaultValue={
                        board.threshold ? board.threshold / 100 : ""
                      }
                    />
                  </label>
                  <p>Clear the amount and save to turn off free delivery.</p>
                  <Submit label="Save delivery threshold" />
                </>
              ) : (
                <p role="alert">Could not load delivery settings.</p>
              )}
            </form>
            <h2>Offer history</h2>
            {!items.length && <p>No offers on this page.</p>}
            {items.slice(0, 20).map((o) => (
              <article key={o.code} className="border-t py-5 wrap-anywhere">
                <h3>
                  {o.code} / {o.status}
                </h3>
                <p>
                  {o.percent_off
                    ? o.percent_off + "%"
                    : formatPKR(o.amount_minor ?? 0)}{" "}
                  off orders from {formatPKR(o.minimum_minor)}
                </p>
                <p>
                  {date.format(new Date(o.starts_at))} to{" "}
                  {date.format(new Date(o.ends_at))} PKT
                </p>
                <p>
                  {o.first_slug && (
                    <span>
                      Bundle / {o.first_slug} + {o.second_slug} /{" "}
                    </span>
                  )}
                  {o.uses} of {o.max_uses} used
                </p>
                {["Live", "Scheduled"].includes(o.status) && (
                  <details>
                    <summary>Stop offer</summary>
                    <form action={save}>
                      <input type="hidden" name="op" value="stop" />
                      <input type="hidden" name="token" value={o.code} />
                      <p>This permanently disables the code for new orders.</p>
                      <Submit label={"Confirm stop " + o.code} />
                    </form>
                  </details>
                )}
              </article>
            ))}
            {page > 1 && (
              <Link href={"?page=" + (page - 1)}>Previous offers</Link>
            )}{" "}
            {items.length > 20 && page < 99999 && (
              <Link href={"?page=" + (page + 1)}>Next offers</Link>
            )}
          </>
        )}
      </main>
    </div>
  );
}
