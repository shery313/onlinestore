"use client";
import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import { campaign } from "./campaign";
import { useSwipe } from "./use-swipe";
const slides = [
  {
    ...campaign,
    alt: "Two models in sand and ivory tailoring",
    cta: "Shop collection",
  },
  {
    image: "/solen/look0.webp",
    alt: "Outerwear from the lookbook",
    title: "Light Layers.",
    subtitle: "An open trench, soft knit and room to move.",
    cta: "Explore the looks",
  },
  {
    image: "/solen/look2.webp",
    alt: "Tailoring from the lookbook",
    title: "Easy Tailoring.",
    subtitle: "Crisp lines and relaxed silhouettes.",
    cta: "Shop by category",
  },
];
export function CampaignSlider({ live }: { live: boolean }) {
  const [index, setIndex] = useState(0);
  const slide = slides[index];
  function move(step: number) {
    setIndex((i) => (i + step + slides.length) % slides.length);
  }
  const swipe = useSwipe(move);
  return (
    <section
      className="campaign"
      data-slide={index}
      aria-roledescription="carousel"
      aria-label="Featured collections"
      {...swipe}
      onKeyDown={(e) => {
        if (e.altKey || e.ctrlKey || e.metaKey) return;
        if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
          e.preventDefault();
          move(e.key === "ArrowRight" ? 1 : -1);
        }
      }}
    >
      <Image
        key={slide.image}
        src={slide.image}
        alt={slide.alt}
        width={index ? 623 : 1983}
        height={index ? 623 : 793}
        unoptimized
        fetchPriority={index ? "auto" : "high"}
        loading="eager"
      />
      <div className="wrap" aria-live="polite" aria-atomic="true">
        <h1 key={slide.title}>{slide.title}</h1>
        <p key={slide.subtitle}>{slide.subtitle}</p>
        <Link
          className="editorial-button"
          href={
            index === 1
              ? "#lookbook"
              : index === 2 || !live
                ? "#categories"
                : "/search?sort=new"
          }
        >
          {slide.cta}
        </Link>
      </div>
      <div className="slide-controls">
        <button
          type="button"
          aria-label="Previous collection"
          onClick={() => move(-1)}
        >
          &larr;
        </button>
        <span aria-hidden="true">
          0{index + 1} / 0{slides.length}
        </span>
        <button
          type="button"
          aria-label="Next collection"
          onClick={() => move(1)}
        >
          &rarr;
        </button>
      </div>
    </section>
  );
}
