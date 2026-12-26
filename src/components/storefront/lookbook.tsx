"use client";
import { useSwipe } from "./use-swipe";

import Link from "next/link";
import Image from "next/image";
import { useRef, useState, useEffect } from "react";
import { looks } from "./campaign";

export function Lookbook({
  edit,
  hideCategories = false,
  productLinks,
}: {
  hideCategories?: boolean;
  edit: "women" | "men" | null;
  productLinks?: (string | null)[];
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [index, setIndex] = useState(0);

  const rail = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ first: true, last: false });
  useEffect(() => {
    const el = rail.current;
    if (!el) return;
    function update() {
      if (!el) return;
      const first = el.scrollLeft <= 2,
        last = el.scrollWidth - el.clientWidth - el.scrollLeft <= 2;
      setEdges((prev) =>
        prev.first === first && prev.last === last ? prev : { first, last },
      );
    }
    const observer = new ResizeObserver(update);
    observer.observe(el);
    el.addEventListener("scroll", update, { passive: true });
    return () => {
      observer.disconnect();
      el.removeEventListener("scroll", update);
    };
  }, []);
  function slide(direction: number) {
    const el = rail.current;
    if (!el) return;
    const cards = el.querySelectorAll("button");
    if (cards.length > 1)
      el.scrollBy({
        left: direction * (cards[1].offsetLeft - cards[0].offsetLeft),
      });
  }
  function move(direction: number) {
    setIndex((i) => (i + direction + looks.length) % looks.length);
  }
  const swipe = useSwipe(move);
  const look = looks[index];
  const productLink = productLinks?.[index];
  const choices = looks
    .map((item, i) => ({ ...item, i }))
    .filter(({ i }) =>
      edit === "men" ? i === 2 : edit === "women" ? i !== 2 : true,
    );
  function show(i: number) {
    setIndex(i);
    ref.current?.showModal();
  }
  return (
    <>
      {!hideCategories && (
        <section className="wrap shelf" id="categories">
          <div className="shelf-title">
            <h2>
              {edit ? (edit === "men" ? "Men" : "Women") : "Shop by Category"}
            </h2>
            {edit && <Link href="/#categories">All categories</Link>}
          </div>
          <div className="tile-grid">
            {choices.map(({ i, name }) => (
              <button
                key={name}
                onClick={() => show(i)}
                className="category-tile"
              >
                <span className="print">
                  <Image
                    src={"/solen/look" + i + ".webp"}
                    width={623}
                    height={623}
                    alt=""
                    unoptimized
                  />
                </span>
                <span>{name}</span>
              </button>
            ))}
          </div>
        </section>
      )}
      <section
        id="lookbook"
        tabIndex={-1}
        aria-labelledby="looks-title"
        className="wrap shelf"
      >
        <div className="shelf-title look-heading">
          <div>
            <p className="caption">Style notes</p>
            <h2 id="looks-title">The Lookbook</h2>
          </div>
          <div className="rail-controls">
            <button
              type="button"
              aria-label="Previous looks"
              aria-controls="looks-track"
              aria-disabled={edges.first}
              onClick={() => slide(-1)}
            >
              &larr;
            </button>
            <button
              type="button"
              aria-label="Next looks"
              aria-controls="looks-track"
              aria-disabled={edges.last}
              onClick={() => slide(1)}
            >
              &rarr;
            </button>
          </div>
        </div>
        <div className="tile-grid look-track" id="looks-track" ref={rail}>
          {looks.map(({ piece, tone, name, color }, i) => (
            <button
              id={"piece-" + name}
              className="piece"
              aria-haspopup="dialog"
              key={name}
              onClick={() => show(i)}
            >
              <span className="print">
                <Image
                  src={"/solen/piece" + i + ".webp"}
                  width={623}
                  height={623}
                  alt=""
                  unoptimized
                />
              </span>
              <span className="shade">
                <span style={{ backgroundColor: tone }} />
                {color}
              </span>
              <span className="piece-title">{piece}</span>
            </button>
          ))}
        </div>
      </section>
      <dialog
        ref={ref}
        className="look-modal"
        onKeyDown={(e) => {
          if (e.altKey || e.ctrlKey || e.metaKey) return;
          if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
            e.preventDefault();
            move(e.key === "ArrowRight" ? 1 : -1);
          }
        }}
        aria-label="Lookbook"
        onClick={(e) => {
          if (e.target === e.currentTarget) ref.current?.close();
        }}
      >
        <div className="look-body">
          <button
            className="dismiss"
            aria-label="Close lookbook"
            onClick={() => ref.current?.close()}
          >
            ×
          </button>
          <Image
            key={index}
            {...swipe}
            src={"/solen/look" + index + ".webp"}
            width={623}
            height={623}
            unoptimized
            alt={look.name}
          />
          <div aria-live="polite">
            <p className="caption">
              Look 0{index + 1} / 0{looks.length}
            </p>
            <h2>{look.piece}</h2>
            <p>{look.note}</p>
            {productLink && (
              <Link
                className="editorial-button"
                href={productLink}
                prefetch={false}
              >
                Shop this look
              </Link>
            )}
            <div className="look-pager">
              <button onClick={() => move(-1)}>← Previous</button>
              <button onClick={() => move(1)}>Next →</button>
            </div>
          </div>
        </div>
      </dialog>
    </>
  );
}
