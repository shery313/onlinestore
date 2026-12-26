import { SizeGuide } from "./size-guide";
import Link from "next/link";
import type { product } from "@/modules/catalog/read";
import { optionLabel } from "./collection";
import { swatch } from "./swatch";
import { hasSizePalette, sizeOrder } from "./variant-options";

type Product = Exclude<Awaited<ReturnType<typeof product>>, string | null>;
type Variant = Product["selected"];
function link(v: Variant) {
  return {
    pathname: "/products/" + v.slug,
    query: v.is_primary ? {} : { sku: v.sku },
  };
}

export function VariantPicker({ selected, variants }: Product) {
  if (!hasSizePalette(variants))
    return (
      <>
        <p className="product-label">Options</p>
        <nav className="variant-links" aria-label="Product options">
          {variants.map((v) => (
            <Link
              key={v.sku}
              scroll={false}
              prefetch={false}
              aria-current={v.sku === selected.sku ? "page" : undefined}
              href={link(v)}
            >
              {v.in_stock ? (
                optionLabel(v)
              ) : (
                <>
                  <s>{optionLabel(v)}</s>
                  <span className="sr-only"> out of stock</span>
                </>
              )}
            </Link>
          ))}
        </nav>
      </>
    );
  const colors = variants.filter(
    (v) => v.options.Size === selected.options.Size,
  );
  const fits = variants
    .filter((v) => v.options.Color === selected.options.Color)
    .sort(
      (a, b) =>
        sizeOrder.indexOf(String(a.options.Size)) -
        sizeOrder.indexOf(String(b.options.Size)),
    );
  return (
    <>
      <p className="product-label">Color</p>
      <nav className="variant-links product-colors" aria-label="Color">
        {colors.map((v) => (
          <Link
            key={v.sku}
            scroll={false}
            prefetch={false}
            aria-current={v.sku === selected.sku ? "page" : undefined}
            href={link(v)}
          >
            {swatch(v.options)}
            {v.in_stock ? (
              String(v.options.Color)
            ) : (
              <>
                <s>{String(v.options.Color)}</s>
                <span className="sr-only">
                  {" "}
                  out of stock in size {String(v.options.Size)}
                </span>
              </>
            )}
          </Link>
        ))}
      </nav>
      <div className="fit-heading">
        <p className="product-label">Size</p>
        <SizeGuide
          chart={selected.size_guide}
          slug={selected.slug}
          selected={String(selected.options.Size)}
          choices={fits.map((v) => ({
            size: String(v.options.Size),
            sku: v.sku,
            available: v.in_stock,
          }))}
        />
      </div>
      <nav className="variant-links product-sizes" aria-label="Size">
        {fits.map((v) => (
          <Link
            key={v.sku}
            scroll={false}
            prefetch={false}
            aria-current={v.sku === selected.sku ? "page" : undefined}
            href={link(v)}
          >
            {v.in_stock ? (
              String(v.options.Size)
            ) : (
              <>
                <s>{String(v.options.Size)}</s>
                <span className="sr-only"> out of stock</span>
              </>
            )}
          </Link>
        ))}
      </nav>
    </>
  );
}
