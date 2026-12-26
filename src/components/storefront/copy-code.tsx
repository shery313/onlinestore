"use client";
import { useEffect, useRef, useState } from "react";

export function CopyCode({ code }: { code: string }) {
  const [feedback, setFeedback] = useState("");
  const text = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!feedback) return;
    const timer = window.setTimeout(() => setFeedback(""), 2500);
    return () => window.clearTimeout(timer);
  }, [feedback]);
  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setFeedback("Copied");
    } catch {
      if (text.current) window.getSelection()?.selectAllChildren(text.current);
      setFeedback("Select to copy");
    }
  }
  return (
    <button
      type="button"
      className="offer-code"
      onClick={copy}
      aria-label={"Copy coupon " + code}
    >
      <span ref={text}>{code}</span>
      <svg
        width="14"
        height="14"
        viewBox="0 0 20 20"
        stroke="currentColor"
        strokeWidth="1.5"
        fill="none"
        aria-hidden="true"
      >
        <rect x="7" y="7" width="10" height="11" rx="1.5" />
        <path d="M12 5V2H2v11h3" />
      </svg>
      <span role="status">{feedback}</span>
    </button>
  );
}
