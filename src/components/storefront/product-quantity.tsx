"use client";
import { useState } from "react";
import { useFormStatus } from "react-dom";
import { en } from "@/lib/en";

export function ProductQuantity() {
  const [units, setUnits] = useState("1");
  const { pending } = useFormStatus();
  const count = Number(units);
  function change(step: number) {
    const next = Number.isInteger(count) ? count + step : 1;
    setUnits(String(Math.max(1, Math.min(next, 99))));
  }
  return (
    <div className="product-quantity">
      <button
        type="button"
        aria-label="Decrease quantity"
        disabled={pending || count <= 1}
        onClick={() => change(-1)}
      >
        −
      </button>
      <input
        type="number"
        inputMode="numeric"
        name="units"
        min="1"
        max="99"
        required
        aria-label={en.quantity}
        value={units}
        readOnly={pending}
        onChange={(event) => setUnits(event.target.value)}
      />
      <button
        type="button"
        aria-label="Increase quantity"
        disabled={pending || count >= 99}
        onClick={() => change(1)}
      >
        +
      </button>
    </div>
  );
}
