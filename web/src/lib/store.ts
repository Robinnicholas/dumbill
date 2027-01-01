"use client";

import { useSyncExternalStore } from "react";
import { toDay } from "./dates";
import { seedState } from "./seed";
import type { GymState } from "./types";

// Prototype storage: this browser only. Two tabs stay in step, two devices do not.
const KEY = "gym-demo-v1";

let state: GymState | null = null;
let previous: GymState | null = null;
const listeners = new Set<() => void>();

function load(): GymState {
  const today = toDay(new Date());
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "null") as GymState | null;
    // Rebuilt each day, so "8 days ago" is always true.
    if (saved?.today === today) return saved;
  } catch {
    // Unreadable or blocked storage: start from the demo data.
  }
  return seedState(today);
}

function save(next: GymState) {
  state = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // Private windows can refuse storage. The demo still works until the tab closes.
  }
  listeners.forEach((listener) => listener());
}

function onStorage(event: StorageEvent) {
  if (event.key !== KEY) return;
  state = load();
  listeners.forEach((listener) => listener());
}

export function subscribe(listener: () => void) {
  if (listeners.size === 0) window.addEventListener("storage", onStorage);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) window.removeEventListener("storage", onStorage);
  };
}

/** The state right now, for event handlers. Screens should use useGym. */
export function currentState(): GymState {
  state ??= load();
  return state;
}

/** Null on the server and during hydration, the demo state after that. */
export function useGym(): GymState | null {
  return useSyncExternalStore(subscribe, currentState, () => null);
}

export function update(change: (state: GymState) => GymState) {
  const current = currentState();
  const next = change(current);
  if (next === current) return;
  previous = current;
  save(next);
}

export function undo() {
  if (!previous) return;
  save(previous);
  previous = null;
}

export function resetDemo() {
  previous = null;
  save(seedState(toDay(new Date())));
}

export function timeNow(): string {
  const now = new Date();
  return `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
}
