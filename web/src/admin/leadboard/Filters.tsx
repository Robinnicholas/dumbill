"use client";

import { useRouteTransition } from "@payloadcms/ui";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { BUTTON } from "../ui/button.ts";
import { boardLink } from "./board.ts";

/** Searches the board. What is searched for goes into the URL, so a reload or a shared link shows the same board. */
export function Filters({ search }: { search: string }) {
  const router = useRouter();
  const { startRouteTransition } = useRouteTransition();
  const [q, setQ] = useState(search);
  const show = (next: string) => startRouteTransition(() => router.push(boardLink(next), { scroll: false }));

  return (
    <form
      className="lb-search"
      role="search"
      onSubmit={(event) => {
        event.preventDefault();
        show(q.trim());
      }}
    >
      <input
        className="gym-input"
        type="search"
        autoComplete="off"
        aria-label="Search by name or phone"
        placeholder="Search by name or phone"
        value={q}
        onChange={(event) => setQ(event.target.value)}
      />
      {search ? (
        <button
          type="button"
          className={BUTTON}
          onClick={() => {
            setQ("");
            show("");
          }}
        >
          Clear
        </button>
      ) : null}
    </form>
  );
}
