"use client";
import Link from "next/link";
import { useState, useRef } from "react";
import type { SizeChart } from "@/modules/catalog/read";

type Option = { size: string; sku: string; available: boolean };
export function SizeGuide({
  chart,
  slug,
  selected,
  choices,
}: {
  chart?: SizeChart | null;
  slug: string;
  selected: string;
  choices: Option[];
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [unit, setUnit] = useState<"cm" | "in">("cm");
  const rows =
    chart?.rows.filter((r) => choices.some((c) => c.size === r.size)) ?? [];
  const format = (v: number) =>
    unit === "cm" ? String(v) : (v / 2.54).toFixed(1);
  const close = () => dialog.current?.close();
  return (
    <>
      <button
        className="guide-link"
        type="button"
        aria-haspopup="dialog"
        onClick={() => dialog.current?.showModal()}
      >
        <svg
          width="19"
          height="19"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          aria-hidden="true"
        >
          <path d="m3 16 13-13 5 5L8 21zM7 12l3 3m0-6 2 2m1-5 3 3" />
        </svg>
        Size guide
      </button>
      <dialog
        ref={dialog}
        aria-labelledby="guide-title"
        className="fit-dialog"
        onClick={(e) => {
          if (e.target === e.currentTarget) close();
        }}
      >
        <div className="fit-body">
          <div className="drawer-top">
            <h2 id="guide-title">Size guide</h2>
            <button type="button" aria-label="Close size guide" onClick={close}>
              &times;
            </button>
          </div>
          {rows.length > 0 ? (
            <>
              <div className="fit-units">
                <p>
                  {chart?.sample
                    ? "Sample body measurements"
                    : "Body measurements"}
                </p>
                <div role="group" aria-label="Units">
                  {(["cm", "in"] as const).map((u) => (
                    <button
                      type="button"
                      key={u}
                      aria-pressed={unit === u}
                      onClick={() => setUnit(u)}
                    >
                      {u}
                    </button>
                  ))}
                </div>
              </div>
              <table>
                <caption className="sr-only">
                  Body measurements in{" "}
                  {unit === "cm" ? "centimeters" : "inches"}
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Size</th>
                    <th scope="col">Chest</th>
                    <th scope="col">Waist</th>
                    <th scope="col">Hips</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => {
                    const choice = choices.find((c) => c.size === row.size)!;
                    return (
                      <tr key={row.size} data-current={row.size === selected}>
                        <th scope="row">
                          {choice.available ? (
                            <Link
                              href={{
                                pathname: "/products/" + slug,
                                query: { sku: choice.sku },
                              }}
                              aria-current={
                                row.size === selected ? "true" : undefined
                              }
                              onClick={close}
                              prefetch={false}
                              scroll={false}
                            >
                              {row.size}
                            </Link>
                          ) : (
                            <s>
                              {row.size}
                              <span className="sr-only"> unavailable</span>
                            </s>
                          )}
                        </th>
                        {[row.chest, row.waist, row.hips].map(([a, b], i) => (
                          <td key={i}>
                            {format(a)}&ndash;{format(b)}
                          </td>
                        ))}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <p>
                Select an underlined size to keep the current color. Crossed-out
                sizes are sold out.
              </p>
            </>
          ) : (
            <p>Measurements for this item are not available yet.</p>
          )}
          <h3>How to measure</h3>
          <p>Keep the tape level and comfortably loose.</p>
          <dl>
            <dt>Chest</dt>
            <dd>Measure around the fullest part of your chest.</dd>
            <dt>Waist</dt>
            <dd>Wrap the tape around your natural waist.</dd>
            <dt>Hips</dt>
            <dd>
              Stand with feet together and measure around the widest part of
              your hips.
            </dd>
          </dl>
        </div>
      </dialog>
    </>
  );
}
