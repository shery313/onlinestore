"use client";
import Image, { type ImageLoaderProps } from "next/image";
import { useLayoutEffect, useRef, useState } from "react";
import { useSwipe } from "./use-swipe";
import { en } from "@/lib/en";

type Picture = { src: string; alt: string };
function rendition({ src, width }: ImageLoaderProps) {
  return src + "/" + (width <= 160 ? 160 : width <= 640 ? 640 : 1600) + ".webp";
}

export function Photo({
  photo,
  mode,
}: {
  photo: Picture;
  mode: "thumb" | "bag" | "card" | "main";
}) {
  const [failed, setFailed] = useState("");
  return (
    <span className="relative grid aspect-square w-full place-items-center overflow-hidden rounded-xl bg-[var(--wash)]">
      {failed === photo.src ? (
        <span className="text-center text-xs">{en.imageUnavailable}</span>
      ) : (
        <Image
          key={photo.src}
          loader={rendition}
          src={photo.src}
          alt={mode === "thumb" ? "" : photo.alt}
          fill
          className="object-contain"
          loading={mode === "main" ? "eager" : "lazy"}
          fetchPriority={mode === "main" ? "high" : "auto"}
          sizes={
            mode === "thumb"
              ? "64px"
              : mode === "bag"
                ? "(min-width: 640px) 144px, 84px"
                : mode === "card"
                  ? "(min-width: 1024px) 360px, (min-width: 640px) 45vw, 90vw"
                  : "(min-width: 1387px) 640px, (min-width: 840px) 46vw, 90vw"
          }
          onError={() => setFailed(photo.src)}
        />
      )}
    </span>
  );
}

export function Gallery({ photos }: { photos: Picture[] }) {
  const [index, select] = useState(0);
  const swipe = useSwipe((direction) => {
    if (photos.length > 1)
      select((i) => (i + direction + photos.length) % photos.length);
  });
  const photo = photos[index] ?? photos[0];
  if (!photo) return null;
  return (
    <section aria-label={en.gallery}>
      <div className="product-print" {...(photos.length > 1 ? swipe : {})}>
        <Photo photo={photo} mode="main" />
        <PhotoViewer key={photo.src} photo={photo} />
        {photos.length > 1 && (
          <span className="product-count" aria-live="polite" aria-atomic="true">
            {index + 1} / {photos.length}
            <span className="sr-only"> · {photo.alt}</span>
          </span>
        )}
      </div>
      {photos.length > 1 && (
        <div className="product-thumbnails">
          {photos.map((item, i) => (
            <button
              key={item.src}
              type="button"
              aria-label={i + 1 + " · " + item.alt}
              aria-pressed={item === photo}
              onClick={() => select(i)}
            >
              <Photo photo={item} mode="thumb" />
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

function PhotoViewer({ photo }: { photo: Picture }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<"closed" | "fit" | "zoom">("closed");
  const [failed, setFailed] = useState(false);
  const full = rendition({ src: photo.src, width: 1600 });
  const zoomed = view === "zoom";

  useLayoutEffect(() => {
    const node = panel.current;
    if (zoomed && node) {
      node.scrollLeft = (node.scrollWidth - node.clientWidth) / 2;
      node.scrollTop = (node.scrollHeight - node.clientHeight) / 2;
    }
  }, [zoomed]);

  return (
    <>
      <button
        type="button"
        className="product-expand"
        aria-label={en.fullImage}
        aria-haspopup="dialog"
        onClick={() => {
          setView("fit");
          dialog.current?.showModal();
        }}
      >
        <svg
          width="44"
          height="44"
          viewBox="0 0 44 44"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          aria-hidden="true"
        >
          <circle cx="20" cy="20" r="7.5" />
          <path d="M25.5 25.5 32 32M17 20h6M20 17v6" />
        </svg>
      </button>
      <noscript>
        <a href={full}>{en.fullImage}</a>
      </noscript>
      <dialog
        className="product-viewer"
        ref={dialog}
        aria-label="Product photo"
        onClose={() => {
          setView("closed");
          setFailed(false);
        }}
        onClick={(event) => {
          if (event.target === event.currentTarget) dialog.current?.close();
        }}
      >
        <div>
          <div className="product-viewer-tools">
            <button
              type="button"
              aria-label="Close photo"
              onClick={() => dialog.current?.close()}
            >
              <span aria-hidden="true">×</span>
            </button>
            <button
              type="button"
              disabled={failed}
              onClick={() => setView(zoomed ? "fit" : "zoom")}
            >
              {zoomed ? "Zoom out" : "Zoom in"}
            </button>
          </div>
          <div
            ref={panel}
            className="product-pan"
            data-zoom={zoomed}
            tabIndex={zoomed ? 0 : -1}
            role="region"
            aria-label={
              zoomed
                ? "Zoomed photo. Use the arrow keys to pan."
                : "Full-size photo"
            }
            onPointerDown={(event) => {
              if (zoomed && event.pointerType === "mouse" && event.button === 0)
                event.currentTarget.setPointerCapture(event.pointerId);
            }}
            onPointerMove={(event) => {
              if (
                event.pointerType === "mouse" &&
                event.currentTarget.hasPointerCapture(event.pointerId)
              )
                event.currentTarget.scrollBy(
                  -event.movementX,
                  -event.movementY,
                );
            }}
          >
            {failed ? (
              <p role="status">{en.imageUnavailable}</p>
            ) : (
              view !== "closed" && (
                <Image
                  src={full}
                  alt={photo.alt}
                  width={1600}
                  height={1600}
                  unoptimized
                  loading="eager"
                  draggable={false}
                  onError={() => setFailed(true)}
                />
              )
            )}
          </div>
        </div>
      </dialog>
    </>
  );
}
