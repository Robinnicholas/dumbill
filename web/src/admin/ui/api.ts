import { useState } from "react";

// Browser-side calls to the gym's own endpoints (src/server/endpoints.ts) and to Payload's.

interface Refusal {
  error?: string;
  errors?: { message?: string; data?: { errors?: { message?: string }[] } }[];
}

/** Sends this, and resolves with the reply, or throws an Error whose message can be shown as it is. */
export async function send<T>(method: "POST" | "PATCH", url: string, body: unknown, whenLost: string): Promise<T> {
  const lost = new Error(`Could not reach the server. It may have been saved already. ${whenLost}`);
  let response: Response;
  try {
    response = await fetch(url, {
      method,
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    throw lost;
  }
  const data = (await response.json().catch(() => null)) as (T & Refusal) | null;
  // Half an answer, or the page of a proxy that gave up waiting.
  if (data === null) throw lost;
  if (!response.ok) {
    const first = data.errors?.[0];
    throw new Error(data.error ?? first?.data?.errors?.[0]?.message ?? first?.message ?? "That did not work. Please try again.");
  }
  return data;
}

/** POSTs to /api/gym/<path>. With a request id, the server recognises a second press (src/server/repeats.ts). */
export function postAction<T = unknown>(path: string, body: Record<string, unknown>): Promise<T> {
  return send("POST", `/api/gym/${path}`, body, body.requestId ? "Pressing again is safe." : "Check before you press again.");
}

/** An id for everything one opened dialog sends. Not randomUUID, which browsers only offer on https and localhost. */
export function useRequestId(): string {
  const [id] = useState(() => Array.from(crypto.getRandomValues(new Uint32Array(4)), (part) => part.toString(36)).join("-"));
  return id;
}
