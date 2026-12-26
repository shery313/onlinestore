import { discover } from "@/modules/catalog/read";
function project(data: Exclude<Awaited<ReturnType<typeof discover>>, string>) {
  return {
    categories: data.categories,
    items: data.items.map(
      ({ slug, title, sku, price_minor, media, in_stock, category_name }) => ({
        slug,
        title,
        sku,
        price_minor,
        photo: media[0] ?? null,
        in_stock,
        category_name,
      }),
    ),
  };
}
export type Discovery = ReturnType<typeof project>;
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const headers = { "Cache-Control": "no-store" };
  if (params.size > 1 || (params.size === 1 && !params.has("q")))
    return new Response(null, { status: 400, headers });
  const data = await discover(params.get("q")).catch(() => "failed" as const);
  if (typeof data === "string")
    return new Response(null, {
      status: data === "invalid" ? 400 : 503,
      headers,
    });
  return Response.json(project(data), { headers });
}
