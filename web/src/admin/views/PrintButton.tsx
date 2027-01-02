"use client";

import { MAIN_BUTTON } from "../ui/button.ts";

export function PrintButton() {
  return (
    <button type="button" className={MAIN_BUTTON} onClick={() => window.print()}>
      Print
    </button>
  );
}
