"use client";
import { useEffect, useState } from "react";
import type { QuickProduct } from "@/app/api/quick-view/route";
import { Photo } from "./gallery";

type Picture = { src: string; alt: string };
export function CardPhoto({
  slug,
  photos,
}: {
  slug: string;
  photos: Picture[];
}) {
  const [hover, setHover] = useState(false);
  const [other, setOther] = useState<{ photo: Picture; shade: string }>();
  const primary = photos[0];
  const url = primary.src;
  useEffect(() => {
    if (!hover || photos[1] || other) return;
    const controller = new AbortController();
    const timeout = setTimeout(async () => {
      try {
        const response = await fetch(
          "/api/quick-view?slug=" + encodeURIComponent(slug),
          { signal: controller.signal },
        );
        if (!response.ok) return;
        const data: QuickProduct = await response.json();
        const alt = data.variants.find(
          (v) =>
            v.photo &&
            v.photo.src !== url &&
            typeof v.options.Color === "string",
        );
        if (alt?.photo && !controller.signal.aborted)
          setOther({ photo: alt.photo, shade: String(alt.options.Color) });
      } catch {
        /* Keep the original photo. */
      }
    }, 220);
    return () => {
      clearTimeout(timeout);
      controller.abort();
    };
  }, [hover, slug, url, photos, other]);
  const alt = photos[1] ?? other?.photo;
  return (
    <span
      className="swap-photo"
      onPointerEnter={(e) => {
        if (e.pointerType === "mouse") setHover(true);
      }}
      onPointerLeave={() => setHover(false)}
    >
      <Photo photo={primary} mode="card" />
      {alt && (
        <span aria-hidden="true" className="alternate-photo" data-show={hover}>
          <Photo photo={alt} mode="card" />
          {other && <span className="alt-tone">Also in {other.shade}</span>}
        </span>
      )}
    </span>
  );
}
