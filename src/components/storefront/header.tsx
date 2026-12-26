import { preferences } from "@/modules/catalog/wishlist";
import { BagProvider } from "./shopping-bag";
import { SavedProvider } from "./saved-items";
import { cookies } from "next/headers";
import { cart } from "@/modules/cart-checkout/cart";
import { Navigation } from "./navigation";
import { CouponOffer } from "./coupon-offer";

async function bagCount() {
  const jar = await cookies();
  if (
    !jar
      .getAll()
      .some(({ name }) => /^store-(cart|customer(?:\.\d+)?)$/.test(name))
  )
    return 0;
  const data = await cart().catch(() => null);
  return data && "items" in data
    ? data.items.reduce((total, item) => total + item.quantity, 0)
    : null;
}
export async function Header({
  children,
  count,
  preview = false,
  home = false,
}: {
  children: React.ReactNode;
  count?: number | null;
  preview?: boolean;
  home?: boolean;
}) {
  const [initial, total] = await Promise.all([
    preferences().catch(() => null),
    count === undefined ? bagCount() : count,
  ]);
  return (
    <SavedProvider initial={initial} key={initial?.scope ?? "offline"}>
      <BagProvider count={total}>
        <div className="announcement">
          <CouponOffer banner />
        </div>
        <Navigation home={home} preview={preview} />
        {children}
      </BagProvider>
    </SavedProvider>
  );
}
