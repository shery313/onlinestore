import Link from "next/link";
import { primaryCards } from "@/modules/catalog/read";
import { formatPKR } from "@/lib/money";
import { Photo } from "./gallery";
import { SaveItem } from "./saved-items";
import { optionLabel } from "./option-label";

export async function Pairings({
  slug,
  links,
}: {
  slug: string;
  links: string[];
}) {
  const products = await primaryCards(
    [...new Set(links)].filter((v) => v !== slug),
  ).catch(() => []);
  const visible = products.filter((p) => p.in_stock && p.media.length);
  if (!visible.length) return null;
  return (
    <section className="pairings" aria-labelledby="outfit-title">
      <div>
        <p className="caption">Styling notes</p>
        <h2 id="outfit-title">Complete the look</h2>
        <p>Choose your color and size on each piece.</p>
      </div>
      <ul>
        {visible.map((p) => (
          <li key={p.slug}>
            <Link
              href={{ pathname: "/products/" + p.slug, query: { sku: p.sku } }}
              prefetch={false}
            >
              <Photo photo={p.media[0]} mode="card" />
              <b>{p.title}</b>
              <span>{formatPKR(p.price_minor)}</span>
              <small>{optionLabel(p)}</small>
            </Link>
            <SaveItem title={p.title} sku={p.sku} />
          </li>
        ))}
      </ul>
    </section>
  );
}
