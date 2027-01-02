"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { Day } from "../../lib/types.ts";
import { BUTTON } from "../ui/button.ts";
import { ReplyDialog, type Call, type Person } from "./ReplyDialog.tsx";

interface Props {
  label: string;
  person: Person;
  today: Day;
  call?: Call;
}

/** Opens the question what the member said, and brings the list up to date afterwards. */
export function ReplyButton({ label, person, today, call }: Props) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [refreshing, startRefresh] = useTransition();

  return (
    <>
      {/* Not disabled while the list loads again: that would take the keyboard focus away. */}
      <button type="button" className={BUTTON} onClick={() => !refreshing && setOpen(true)} aria-label={`${label}: ${person.name}`}>
        {label}
      </button>
      {open ? (
        <ReplyDialog
          person={person}
          today={today}
          call={call}
          onSaved={() => startRefresh(() => router.refresh())}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  );
}
