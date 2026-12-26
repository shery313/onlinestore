import type { Category, Product } from "@/modules/catalog/admin";
import { save } from "@/app/admin/catalog/actions";
import { Submit } from "@/components/ui/submit";

export function Context({
  record,
  operation,
}: {
  record?: { id: string; updated_at: string };
  operation: string;
}) {
  return (
    <>
      <input type="hidden" name="item" value={record?.id ?? ""} />
      <input type="hidden" name="revision" value={record?.updated_at ?? ""} />
      <input type="hidden" name="operation" value={operation} />
    </>
  );
}
function Slug({ record }: { record?: Product }) {
  return (
    <label>
      URL slug
      <input
        name="slug"
        required
        pattern="[a-z0-9]+(-[a-z0-9]+)*"
        defaultValue={record?.slug}
        maxLength={160}
        placeholder="lowercase-words"
      />
    </label>
  );
}
export function CategoryForm({
  all,
  record,
}: {
  all: Category[];
  record?: Category;
}) {
  return (
    <form action={save}>
      <Context operation="category" record={record} />
      <label>
        Category name
        <input
          required
          maxLength={120}
          name="label"
          defaultValue={record?.name}
        />
      </label>
      <label>
        URL slug
        <input
          required
          pattern="[a-z0-9]+(-[a-z0-9]+)*"
          maxLength={120}
          name="handle"
          defaultValue={record?.slug}
          placeholder="lowercase-words"
        />
      </label>
      <label>
        Parent
        <select name="parent" defaultValue={record?.parent_id ?? ""}>
          <option value="">Top level</option>
          {all
            .filter((g) => g.id !== record?.id)
            .map((g) => (
              <option key={g.id} value={g.id}>
                {g.name} / {g.slug}
              </option>
            ))}
        </select>
      </label>
      <label>
        Status
        <select
          name="state"
          defaultValue={record?.published ? "live" : "draft"}
        >
          <option value="draft">Draft</option>
          <option value="live">Published</option>
          {record && <option value="archive">Archive unused category</option>}
        </select>
      </label>
      <Submit label={record ? "Save category" : "Create category"} />
    </form>
  );
}
export function DetailsForm({
  all,
  record,
}: {
  all: Category[];
  record?: Product;
}) {
  return (
    <form action={save}>
      <Context operation="details" record={record} />
      <label>
        Title
        <input
          name="title"
          required
          maxLength={200}
          defaultValue={record?.title}
        />
      </label>
      <Slug record={record} />
      <label>
        Category
        <select
          name="category"
          required
          defaultValue={record?.category_id ?? ""}
        >
          <option value="">Choose a category</option>
          {all.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name} / {c.slug}
              {c.published ? "" : " (draft)"}
            </option>
          ))}
        </select>
      </label>
      <label>
        Brand (optional)
        <input
          name="brand"
          maxLength={120}
          defaultValue={record?.brand ?? ""}
        />
      </label>
      <label>
        Short description
        <textarea
          name="summary"
          maxLength={500}
          defaultValue={record?.short_description}
        />
      </label>
      <label>
        Full description
        <textarea
          rows={5}
          name="description"
          maxLength={30000}
          defaultValue={record?.description}
        />
      </label>
      <label>
        SEO title (optional)
        <input
          name="seo_title"
          maxLength={200}
          defaultValue={record?.seo_title ?? ""}
        />
      </label>
      <label>
        SEO description (optional)
        <textarea
          name="seo_description"
          maxLength={500}
          defaultValue={record?.seo_description ?? ""}
        />
      </label>
      <Submit label={record ? "Save details" : "Create draft"} />
    </form>
  );
}
export function Archive({
  product,
  child,
  kind,
}: {
  product: Product;
  child?: string;
  kind: "image" | "variant" | "product";
}) {
  return (
    <form action={save}>
      <Context
        record={product}
        operation={kind === "product" ? "archive" : "archive_" + kind}
      />
      {child && <input type="hidden" name="id" value={child} />}
      <label className="flex items-center gap-3">
        <input type="checkbox" required name="confirm" value="yes" />
        Confirm archive of this {kind}
      </label>
      <Submit label={"Archive " + kind} />
    </form>
  );
}
export function VariantForm({
  product,
  variant: v,
}: {
  product: Product;
  variant?: Product["variants"][number];
}) {
  const price = v
    ? String(BigInt(v.price_minor) / 100n) +
      "." +
      String(BigInt(v.price_minor) % 100n).padStart(2, "0")
    : "";
  return (
    <>
      <form action={save}>
        <Context record={product} operation="variant" />
        <input type="hidden" name="id" value={v?.id ?? ""} />
        <label>
          SKU
          <input name="sku" required maxLength={80} defaultValue={v?.sku} />
        </label>
        <label>
          Price (PKR)
          <input
            inputMode="decimal"
            name="price"
            pattern="[0-9]{1,14}([.][0-9]{1,2})?"
            required
            defaultValue={price}
          />
        </label>
        <label>
          Weight in grams (optional)
          <input
            name="weight"
            type="number"
            min={1}
            max={2147483647}
            defaultValue={v?.weight_grams ?? ""}
          />
        </label>
        <label>
          Options (one name=value per line)
          <textarea
            name="options"
            maxLength={1000}
            placeholder={"Size=Small\nColour=Blue"}
            defaultValue={Object.entries(v?.options ?? {})
              .map(([k, value]) => k + "=" + value)
              .join("\n")}
          />
        </label>
        <label>
          Status
          <select name="active" defaultValue={v && !v.active ? "no" : "yes"}>
            <option value="yes">Active</option>
            <option value="no">Inactive</option>
          </select>
        </label>
        <Submit label={v ? "Save variant" : "Add variant"} />
      </form>
      {v && <Archive product={product} kind="variant" child={v.id} />}
    </>
  );
}
