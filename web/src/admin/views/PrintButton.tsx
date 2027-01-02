"use client";

export function PrintButton() {
  return (
    <button type="button" className="gym-btn gym-btn--main" onClick={() => window.print()}>
      Print
    </button>
  );
}
