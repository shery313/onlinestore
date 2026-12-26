"use client";
import { useRef, type TouchEvent } from "react";

export function useSwipe(move: (direction: 1 | -1) => void) {
  const start = useRef<{ x: number; y: number } | null>(null);
  return {
    onTouchStart(e: TouchEvent) {
      if (
        e.target instanceof Element &&
        e.target.closest("dialog") !== e.currentTarget.closest("dialog")
      ) {
        start.current = null;
        return;
      }
      const t = e.touches[0];
      start.current =
        e.touches.length === 1 ? { x: t.clientX, y: t.clientY } : null;
    },
    onTouchCancel() {
      start.current = null;
    },
    onTouchEnd(e: TouchEvent) {
      const first = start.current;
      start.current = null;
      if (!first || e.touches.length) return;
      const t = e.changedTouches[0];
      const dx = t.clientX - first.x;
      if (
        Math.abs(dx) >= 48 &&
        Math.abs(dx) > 1.5 * Math.abs(t.clientY - first.y)
      )
        move(dx < 0 ? 1 : -1);
    },
  };
}
