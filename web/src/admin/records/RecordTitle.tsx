"use client";

import { useDocumentTitle } from "@payloadcms/ui";
import { usePathname } from "next/navigation";
import { useEffect } from "react";

/** Titles an open record, for one that would otherwise be headed by its long id. */
export function RecordTitle({ title }: { title: string }) {
  const { title: shown, setDocumentTitle } = useDocumentTitle();

  // Payload sets its own title a moment after opening, while typing and on every save, and the later one wins.
  // So this repeats until the title is the one shown.
  useEffect(() => {
    if (shown === title) return;
    const again = setInterval(() => setDocumentTitle(title), 30);
    return () => clearInterval(again);
  }, [shown, title, setDocumentTitle]);

  return shown === title ? <span className="gym-titled" hidden /> : null;
}

/** The account page shows the person's own staff record. It is titled for what it is. */
export function AccountTitle() {
  return usePathname() === "/admin/account" ? <RecordTitle title="Your account" /> : null;
}
