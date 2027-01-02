"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";

/** A modal dialog that opens as soon as it is rendered. Render it only while it should be open. */
export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const opener = useRef<Element | null>(null);

  useEffect(() => {
    const dialog = ref.current;
    opener.current ??= document.activeElement;
    if (dialog && !dialog.open) dialog.showModal();
    // Closing by unmounting skips the browser's own return of focus to the opening button.
    return () => (opener.current as HTMLElement | null)?.focus();
  }, []);

  return (
    <dialog
      ref={ref}
      className="gym-dialog"
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="gym-dialog__body">
        <div className="gym-dialog__head">
          <h2 id={titleId} className="gym-dialog__title">
            {title}
          </h2>
          <button type="button" className="gym-dialog__close" onClick={onClose} aria-label="Close">
            <svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
              <path d="M4 4l12 12M16 4L4 16" />
            </svg>
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
