import Link from "next/link";
import { publicReviews, signedIn } from "@/modules/reviews/service";
import { ReviewForm } from "./review-form";
export async function ProductReviews({
  slug,
  sku,
  page,
}: {
  slug: string;
  sku: string;
  page: number;
}) {
  const [data, customer] = await Promise.all([
    publicReviews(slug, page).catch(() => null),
    signedIn().catch(() => false),
  ]);
  const url = (n: number) => ({
    pathname: "/products/" + slug,
    query: { sku, reviews: String(n) },
    hash: "reviews",
  });
  return (
    <section id="reviews" aria-labelledby="reviews-title">
      <div>
        <h2 id="reviews-title">Customer reviews</h2>
        {data && data.count > 0 && (
          <p className="rating-score">
            {data.average?.toFixed(1)} / 5 <span>({data.count})</span>
          </p>
        )}
        <p>Only verified purchases can be reviewed after delivery.</p>
        {customer ? (
          <details>
            <summary>Write a review</summary>
            <ReviewForm item={slug} />
          </details>
        ) : (
          <Link href="/login" prefetch={false}>
            Sign in to review or report
          </Link>
        )}
      </div>
      <div>
        {!data ? (
          <p role="status">Reviews are temporarily unavailable.</p>
        ) : (
          <>
            {!data.rows.length && (
              <p>
                {page === 1 ? "No published reviews yet." : "No more reviews."}
              </p>
            )}
            {data.rows.map((row) => (
              <article key={row.id}>
                <p>
                  <span aria-label={row.rating + " out of 5 stars"}>
                    {"\u2605".repeat(row.rating)}
                    {"\u2606".repeat(5 - row.rating)}
                  </span>{" "}
                  &middot; Verified purchase
                </p>
                <p>{row.body}</p>
                <time dateTime={row.created_at}>
                  {row.created_at.slice(0, 10)}
                </time>
                {customer && <ReviewForm item={slug} report={row.id} />}
              </article>
            ))}
            <nav aria-label="Review pages">
              {page > 1 && <Link href={url(page - 1)}>Previous reviews</Link>}
              {page * 5 < data.count && page < 10000 && (
                <Link href={url(page + 1)}>More reviews</Link>
              )}
            </nav>
          </>
        )}
      </div>
    </section>
  );
}
