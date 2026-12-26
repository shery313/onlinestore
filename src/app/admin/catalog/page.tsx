import Link from "next/link";
import { redirect } from "next/navigation";
import { readCatalog } from "@/modules/catalog/admin";
import { CategoryForm, DetailsForm } from "@/components/admin/catalog-forms";
import { CatalogEditor } from "@/components/admin/catalog-editor";
import { en } from "@/lib/en";
export const dynamic = "force-dynamic";
export const metadata = { title: "Product catalog" };
const notices = new Map([
  ["ok", "Saved. Review the latest catalog below."],
  [
    "invalid",
    "Check the fields, SKU, slug, options and prices. Each option needs its own name=value line.",
  ],
  [
    "stale",
    "Another change was saved first. Review this version before editing again.",
  ],
  [
    "linked",
    "Publish the parent first, or move linked products and categories before hiding it.",
  ],
  ["stock", "Resolve existing stock before archiving a variant."],
  [
    "duplicate",
    "This slug, SKU, option combination or image position is already used.",
  ],
  ["draft", "Move the product to draft before editing."],
  [
    "media",
    "Check that every active SKU has an image and all three WebP sizes are available.",
  ],
  [
    "file",
    "Choose a valid still JPEG, PNG or WebP up to 850 KiB, 16 megapixels and 8192 pixels per side.",
  ],
  [
    "storage",
    "Image storage is unavailable. Check bucket and upload configuration.",
  ],
  [
    "incomplete",
    "Complete the descriptions, publish the category and choose an active primary SKU.",
  ],
  [
    "failed",
    "Could not confirm the change. Check the catalog before retrying.",
  ],
]);
export default async function Catalog({
  searchParams,
}: PageProps<"/admin/catalog">) {
  const query = await searchParams;
  const data = await readCatalog(query);
  if (!data) redirect("/admin");
  const notice =
    typeof query.result === "string" ? notices.get(query.result) : null;
  const category =
    data === "failed"
      ? undefined
      : data.categories.find((c) => c.id === query.category);
  return (
    <div className="staff">
      <nav>
        <strong>{en.staffArea}</strong>
        <Link href="/admin">{en.admin}</Link>
        <Link href="/admin/catalog">Product catalog</Link>
      </nav>
      <main id="main" tabIndex={-1} className="identity catalog-admin">
        <h1>Product catalog</h1>
        {notice && (
          <p
            role={query.result === "ok" ? "status" : "alert"}
            className="mb-5 rounded-lg bg-[var(--wash)] p-4"
          >
            {notice}
          </p>
        )}
        {data === "failed" ? (
          <p role="alert">
            Catalog unavailable or record archived.{" "}
            <Link href="/admin/catalog">Reload catalog</Link>
          </p>
        ) : data.product ? (
          <CatalogEditor p={data.product} all={data.categories} />
        ) : (
          <>
            <div className="grid items-start gap-6 xl:grid-cols-2">
              <section>
                <h2>Products</h2>
                {data.categories.length ? (
                  <details>
                    <summary>Create product</summary>
                    <DetailsForm all={data.categories} />
                  </details>
                ) : (
                  <p>Create a category before adding products.</p>
                )}
                {!data.rows?.length && <p>No products on this page.</p>}
                <ul>
                  {data.rows?.slice(0, 20).map((p) => (
                    <li key={p.id}>
                      <Link
                        prefetch={false}
                        href={"/admin/catalog?item=" + p.id}
                        className="w-full justify-between gap-4"
                      >
                        <span>{p.title}</span>
                        <b>{p.published_at ? "Published" : "Draft"}</b>
                      </Link>
                    </li>
                  ))}
                </ul>
                <div className="flex gap-4">
                  {data.page > 1 && (
                    <Link href={"/admin/catalog?page=" + (data.page - 1)}>
                      Previous
                    </Link>
                  )}
                  {data.rows?.length === 21 && data.page < 99999 && (
                    <Link href={"/admin/catalog?page=" + (data.page + 1)}>
                      Next
                    </Link>
                  )}
                </div>
              </section>
              <section>
                <h2>Categories</h2>
                <details
                  key={category?.id ?? "create"}
                  open={!!category || !data.categories.length}
                >
                  <summary>
                    {category ? "Edit " + category.name : "New category"}
                  </summary>
                  {category && (
                    <Link href="/admin/catalog">Cancel editing</Link>
                  )}
                  <CategoryForm all={data.categories} record={category} />
                </details>
                <ul>
                  {data.categories.map((c) => (
                    <li key={c.id}>
                      <Link
                        prefetch={false}
                        href={"/admin/catalog?category=" + c.id}
                        className="w-full justify-between gap-4"
                      >
                        <span>
                          {
                            data.categories.find((x) => x.id === c.parent_id)
                              ?.name
                          }{" "}
                          {c.parent_id ? "/ " : ""}
                          {c.name}
                        </span>
                        <b>{c.published ? "Published" : "Draft"}</b>
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            </div>
          </>
        )}
      </main>
    </div>
  );
}
