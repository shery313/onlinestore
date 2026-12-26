import type { MetadataRoute } from "next";
import { indexOrigin } from "@/modules/catalog/seo";

export const dynamic = "force-dynamic";
export default function robots(): MetadataRoute.Robots {
  const base = indexOrigin();
  if (!base) return { rules: { userAgent: "*", disallow: "/" } };
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: [
        "/api/",
        "/admin",
        "/account",
        "/cart",
        "/checkout",
        "/login",
        "/register",
        "/forgot-password",
        "/search",
      ],
    },
    sitemap: base + "/sitemap.xml",
  };
}
