export function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const slug = params.get("slug");
  const sku = params.get("sku");
  if (
    !slug ||
    params.getAll("slug").length !== 1 ||
    slug.length > 160 ||
    !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) ||
    params.getAll("sku").length > 1 ||
    (sku && sku.length > 80)
  )
    return new Response(null, { status: 404 });
  const location =
    "/products/" + slug + (sku ? "?" + new URLSearchParams({ sku }) : "");
  return new Response(null, { status: 308, headers: { Location: location } });
}
