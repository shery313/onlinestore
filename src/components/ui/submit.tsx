"use client";

import { useFormStatus } from "react-dom";
import { en } from "@/lib/en";

export function Submit({ label }: { label: string }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} aria-live="polite">
      {pending ? en.waiting : label}
    </button>
  );
}
