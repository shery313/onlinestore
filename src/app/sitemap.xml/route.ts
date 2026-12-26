import { sitemapUrls } from "@/modules/catalog/sitemap";
export const dynamic = "force-dynamic";
export async function GET() {
  const urls = await sitemapUrls().catch(() => null);
  if (!urls)
    return new Response("Sitemap temporarily unavailable", {
      status: 503,
      headers: { "Cache-Control": "no-store", "Retry-After": "300" },
    });
  // The origin is validated and slugs contain only lowercase ASCII letters, digits and hyphens.
  const xml =
    '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
    urls.map((url) => "<url><loc>" + url + "</loc></url>").join("") +
    "</urlset>";
  return new Response(xml, {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control": urls.length
        ? "public, max-age=0, s-maxage=300"
        : "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
