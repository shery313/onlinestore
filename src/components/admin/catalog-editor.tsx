import { PhotoInput } from "./photo-input";
import Link from "next/link";
import type { Category, Product } from "@/modules/catalog/admin";
import { authSettings } from "@/modules/identity/auth-settings";
import { save } from "@/app/admin/catalog/actions";
import { Submit } from "@/components/ui/submit";
import { Photo } from "@/components/storefront/gallery";
import { formatPKR } from "@/lib/money";
import { Archive, Context, DetailsForm, VariantForm } from "./catalog-forms";

function Images({ p }: { p: Product }) {
  const base = authSettings(process.env)?.url;
  return (
    <section>
      <h2>Images</h2>
      <p>
        Upload only public product photos. Anyone with the image URL can view
        it, even in draft or after archival.
      </p>
      {p.media.map((m) => (
        <details key={m.id}>
          <summary>
            {p.variants.find((v) => v.id === m.variant_id)?.sku ??
              "All variants"}{" "}
            / {m.sort_order + 1} &middot; {m.alt_text}
          </summary>
          {base && (
            <div className="max-w-56">
              <Photo
                mode="card"
                photo={{
                  src:
                    base +
                    "/storage/v1/object/public/product-media/" +
                    m.storage_key,
                  alt: m.alt_text,
                }}
              />
            </div>
          )}
          <form action={save}>
            <Context record={p} operation="caption" />
            <input type="hidden" name="id" value={m.id} />
            <label>
              Alt text
              <input
                name="alt"
                required
                maxLength={180}
                defaultValue={m.alt_text}
              />
            </label>
            <Submit label="Save alt text" />
          </form>
          <Archive product={p} kind="image" child={m.id} />
        </details>
      ))}
      <form action={save}>
        <Context record={p} operation="image" />
        <label>
          Photo (JPEG, PNG or WebP up to 850 KiB and 16 megapixels)
          <PhotoInput />
        </label>
        <label>
          Alt text
          <input name="alt" required maxLength={180} />
        </label>
        <label>
          Show for
          <select name="variant">
            <option value="">All variants</option>
            {p.variants.map((v) => (
              <option key={v.id} value={v.id}>
                {v.sku}
              </option>
            ))}
          </select>
        </label>
        <label>
          Gallery position
          <select
            name="position"
            defaultValue={
              [0, 1, 2, 3, 4, 5].find(
                (i) =>
                  !p.media.some((m) => !m.variant_id && m.sort_order === i),
              ) ?? 0
            }
          >
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <option key={i} value={i}>
                {i + 1}
              </option>
            ))}
          </select>
        </label>
        <Submit label="Upload image" />
      </form>
    </section>
  );
}
export function CatalogEditor({ p, all }: { p: Product; all: Category[] }) {
  const active = p.variants.filter((v) => v.active);
  return (
    <>
      <Link href="/admin/catalog">Back to catalog</Link>
      <h2 className="mb-5 text-2xl font-semibold">
        {p.title} &middot; {p.published_at ? "Published" : "Draft"}
      </h2>
      {p.published_at ? (
        <section>
          <Link href={"/products/" + p.slug}>View storefront listing</Link>
          <p>
            Return to draft to edit. Customers will no longer see the product
            until you publish it again.
          </p>
          <form action={save}>
            <Context record={p} operation="draft" />
            <Submit label="Move to draft" />
          </form>
        </section>
      ) : (
        <div className="grid items-start gap-6 xl:grid-cols-2">
          <div className="grid min-w-0 gap-6">
            <section>
              <h2>Product details</h2>
              <DetailsForm record={p} all={all} />
            </section>
            <section>
              <h2>Variants and pricing</h2>
              {p.variants.length === 0 && (
                <p>Add an active SKU to get started.</p>
              )}
              {p.variants.map((v) => (
                <details key={v.id}>
                  <summary>
                    {v.sku} &middot; {formatPKR(v.price_minor)}{" "}
                    {v.active ? "" : " (inactive)"}
                  </summary>
                  <VariantForm product={p} variant={v} />
                </details>
              ))}
              <details open={!p.variants.length}>
                <summary>Add a variant</summary>
                <VariantForm product={p} />
              </details>
            </section>
          </div>
          <div className="grid min-w-0 gap-6">
            <Images p={p} />
            <section>
              <h2>Publish</h2>
              <p>
                Save both descriptions, publish the category and provide a photo
                for each active SKU. One shared photo covers all variants.
              </p>
              {active.length > 0 && (
                <form action={save}>
                  <Context record={p} operation="publish" />
                  <label>
                    Primary SKU
                    <select name="variant" required>
                      {active.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.sku}
                        </option>
                      ))}
                    </select>
                  </label>
                  <Submit label="Publish product" />
                </form>
              )}
            </section>
            <section>
              <details>
                <summary>Archive product</summary>
                <Archive product={p} kind="product" />
              </details>
            </section>
          </div>
        </div>
      )}
    </>
  );
}
