import { product } from "@/modules/catalog/read";

type Product = Exclude<Awaited<ReturnType<typeof product>>, null | string>;

function preview({ selected, variants }: Product) {
  return {
    title: selected.title,
    variants: variants.map(
      ({ sku, options, price_minor, in_stock, media }) => ({
        sku,
        options,
        price_minor,
        in_stock,
        photo: media.at(0) ?? null,
      }),
    ),
  };
}

export type QuickProduct = ReturnType<typeof preview>;

export async function GET(request: Request) {
  const slugs = new URL(request.url).searchParams.getAll("slug");
  const headers = { "Cache-Control": "no-store" };
  if (slugs.length !== 1) return new Response(null, { status: 400, headers });
  // Only the anonymous, published catalog is visible here, including for staff.
  const item = await product({ slug: slugs[0] }).catch(() => "failed" as const);
  if (!item || item === "failed")
    return new Response(null, { status: item ? 503 : 404, headers });
  return Response.json(preview(item), { headers });
}
