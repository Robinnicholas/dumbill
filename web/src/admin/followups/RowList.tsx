"use client";

import { useEffect, useRef, type FocusEvent, type ReactNode } from "react";

/** The rows, keeping the keyboard's place: once a row is dealt with and leaves, focus goes to the one that took its place. */
export function RowList({ children }: { children: ReactNode }) {
  const list = useRef<HTMLUListElement>(null);
  const place = useRef(-1);

  useEffect(() => {
    if (place.current < 0 || document.activeElement !== document.body) return;
    const rows = list.current!.children;
    rows[Math.min(place.current, rows.length - 1)]?.querySelector("a")?.focus({ preventScroll: true });
  }, [children]);

  function remember(event: FocusEvent) {
    const row = event.target.closest(".fu-row");
    if (row) place.current = [...list.current!.children].indexOf(row);
  }

  return (
    <ul ref={list} className="gym-card fu-list" onFocus={remember}>
      {children}
    </ul>
  );
}
