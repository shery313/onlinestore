"use client";
import { useActionState } from "react";
import { Submit } from "@/components/ui/submit";
import { reviewAction } from "@/app/review-actions";

const notices: Record<string, string> = {
  denied: "Sign in again to continue.",
  invalid:
    "Check the rating and review. Leave out links, emails and phone numbers.",
  duplicate: "You have already submitted this review or report.",
  unverified:
    "Only the account that received a delivered order for this item can review it.",
  limited: "Daily limit reached. Please try again later.",
  failed: "Could not confirm this request. Refresh before trying again.",
  submitted: "Thank you. Your review is awaiting moderation.",
  reported: "Thank you. This review has been sent to the moderation team.",
};
export function ReviewForm({
  item,
  report,
}: {
  item: string;
  report?: string;
}) {
  const [status, submit] = useActionState(reviewAction, null);
  if (status === "submitted" || status === "reported")
    return <p role="status">{notices[status]}</p>;
  return (
    <form
      action={submit}
      className={report ? "review-report" : "review-compose"}
    >
      <input type="hidden" name="item" value={item} />
      <input type="hidden" name="op" value={report ? "report" : "submit"} />
      {report ? (
        <input type="hidden" name="review_key" value={report} />
      ) : (
        <>
          <fieldset>
            <legend>Your rating</legend>
            <div>
              {[1, 2, 3, 4, 5].map((n) => (
                <label key={n}>
                  <input type="radio" name="stars" value={n} required />
                  {n} <span aria-hidden="true">&#9733;</span>
                </label>
              ))}
            </div>
          </fieldset>
          <label>
            How did it fit?
            <textarea
              name="comment_text"
              required
              minLength={10}
              maxLength={800}
              rows={4}
              placeholder="Tell us about the fit, fabric or finish."
            />
          </label>
          <p>
            10 to 800 characters. Leave out personal details and links. Reviews
            are checked before publishing.
          </p>
        </>
      )}
      <Submit label={report ? "Report review" : "Submit review"} />
      {status && <p role="alert">{notices[status]}</p>}
    </form>
  );
}
