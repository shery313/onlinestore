import { currentOffer } from "@/modules/cart-checkout/coupon";
import { formatPKR } from "@/lib/money";
import { CopyCode } from "./copy-code";
import { campaign } from "./campaign";

export async function CouponOffer({ banner = false }: { banner?: boolean }) {
  const offer = await currentOffer();
  if (!offer)
    return banner
      ? process.env.STOREFRONT_ANNOUNCEMENT?.trim() || campaign.announcement
      : null;
  const amount = formatPKR(offer.amountMinor).replace(/\.00$/, "");
  const minimum = formatPKR(offer.minimumMinor).replace(/\.00$/, "");
  return (
    <div className={banner ? "offer-banner" : "product-offer"}>
      {banner ? (
        offer.sample ? (
          <span className="preview-label">Preview</span>
        ) : null
      ) : (
        <svg
          aria-hidden="true"
          width="22"
          height="22"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
        >
          <path d="M3 5h18v5a2 2 0 0 0 0 4v5H3v-5a2 2 0 0 0 0-4zM15 5v3m0 2.5v3M15 16v3" />
        </svg>
      )}
      <span>
        {amount} off {minimum}+
      </span>
      <CopyCode code={offer.code} />
    </div>
  );
}
