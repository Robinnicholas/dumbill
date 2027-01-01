"use client";

import { useEffect, useSyncExternalStore } from "react";
import { currentState, subscribe as onGymChange, undo } from "@/lib/store";

interface Toast {
  text: string;
  canUndo: boolean;
}

let current: Toast | null = null;
const listeners = new Set<() => void>();

function set(next: Toast | null) {
  current = next;
  listeners.forEach((l) => l());
}

export function toast(text: string, canUndo = true) {
  set({ text, canUndo });
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function Toaster() {
  const shown = useSyncExternalStore(subscribe, () => current, () => null);

  useEffect(() => {
    if (!shown) return;
    const timer = setTimeout(() => set(null), 6000);
    // Undo belongs to one change. Once something else changes, the offer is gone.
    const shownFor = currentState();
    const stop = onGymChange(() => {
      if (currentState() !== shownFor) set(null);
    });
    return () => {
      clearTimeout(timer);
      stop();
    };
  }, [shown]);

  return (
    <div
      role="status"
      className="pointer-events-none fixed inset-x-0 bottom-20 z-30 flex justify-center px-4 md:bottom-6"
    >
      {shown ? (
        <div className="pointer-events-auto flex items-center gap-3 rounded-lg bg-ink py-1.5 pr-2 pl-4 text-[15px] text-white shadow-lg">
          <span className="py-2">{shown.text}</span>
          {shown.canUndo ? (
            <button
              type="button"
              className="min-h-10 rounded-md px-3 font-semibold underline underline-offset-4"
              onClick={() => {
                undo();
                set(null);
              }}
            >
              Undo
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
