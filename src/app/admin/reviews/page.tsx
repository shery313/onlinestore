import Link from "next/link";
import { redirect } from "next/navigation";
import { reviewQueue } from "@/modules/reviews/service";
import { decide } from "./actions";
import { Submit } from "@/components/ui/submit";
export const metadata = { title: "Review moderation" };
export default async function Reviews({
  searchParams,
}: PageProps<"/admin/reviews">) {
  const data = await reviewQueue();
  if (!data) redirect("/admin");
  const { result } = await searchParams;
  return (
    <div className="staff">
      <nav>
        <Link href="/admin">Dashboard</Link>
        <strong>Reviews</strong>
      </nav>
      <main id="main" tabIndex={-1} className="identity catalog-admin">
        <h1>Review moderation</h1>
        <p>
          Oldest 20 submissions and reports first. Check for private details,
          spam and abusive language before approving. Reported reviews remain
          hidden until approved.
        </p>
        {result === "ok" && <p role="status">Decision saved.</p>}
        {(result === "stale" || result === "failed") && (
          <p role="alert">
            {result === "stale"
              ? "Another decision was saved first."
              : "Could not confirm the decision. Refresh and check the queue."}
          </p>
        )}
        {data === "failed" ? (
          <p role="alert">
            Could not load reviews. <Link href="/admin/reviews">Retry</Link>
          </p>
        ) : !data.length ? (
          <p>No reviews waiting.</p>
        ) : (
          data.map((r) => (
            <article key={r.id} className="border-t py-5">
              <h2>{r.title}</h2>
              <p>
                {r.status} / {r.rating} out of 5 / {r.created_at.slice(0, 10)}
              </p>
              <blockquote>{r.body}</blockquote>
              <div className="flex flex-wrap gap-3">
                {["approved", "rejected"].map((op) => (
                  <form key={op} action={decide}>
                    <input type="hidden" name="expected" value={r.status} />
                    <input type="hidden" name="op" value={op} />
                    <input type="hidden" name="review_key" value={r.id} />
                    <Submit label={op === "approved" ? "Approve" : "Reject"} />
                  </form>
                ))}
              </div>
            </article>
          ))
        )}
      </main>
    </div>
  );
}
