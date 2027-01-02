"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { MAIN_BUTTON } from "../ui/button.ts";
import { Dialog } from "../ui/Dialog.tsx";
import "./members.css";

interface Props {
  title: string;
  submitLabel: string;
  /** Throws an Error with a plain sentence when something is missing or refused. */
  onSubmit: () => Promise<void>;
  onClose: () => void;
  children: ReactNode;
}

/**
 * A dialog with a form. It is placed at the end of the page because member and payment
 * pages are themselves one large form, and a form cannot sit inside another.
 */
export function FormDialog({ title, submitLabel, onSubmit, onClose, children }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const clearError = () => setError(null);

  async function send(event: FormEvent) {
    event.preventDefault();
    // React hands the event on to the page's own form, which would save the record.
    event.stopPropagation();
    setBusy(true);
    clearError();
    try {
      await onSubmit();
    } catch (reason) {
      setError((reason as Error).message);
    }
    setBusy(false);
  }

  return createPortal(
    <Dialog title={title} onClose={onClose}>
      <form className="gym-form" noValidate onSubmit={send} onChange={clearError} onClick={clearError}>
        {children}
        {error ? (
          <p role="alert" className="gym-error">
            {error}
          </p>
        ) : null}
        <button type="submit" className={`${MAIN_BUTTON} gym-wide`} disabled={busy}>
          {busy ? "Saving" : submitLabel}
        </button>
      </form>
    </Dialog>,
    document.body,
  );
}
