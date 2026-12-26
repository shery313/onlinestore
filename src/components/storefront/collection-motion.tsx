"use client";
import { useEffect } from "react";

export function CollectionMotion({ edit }: { edit: string | null }) {
  useEffect(() => {
    if (
      !("IntersectionObserver" in window) ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    )
      return;
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        observer.unobserve(entry.target);
        if (entry.boundingClientRect.top >= 0)
          entry.target.classList.add("in-frame");
      }
    });
    const cards = document.querySelectorAll(
      ".editorial .tile-grid > *, .editorial .shelf-title",
    );
    cards.forEach((card) => observer.observe(card));
    return () => {
      observer.disconnect();
      cards.forEach((card) => card.classList.remove("in-frame"));
    };
  }, [edit]);
  return null;
}
