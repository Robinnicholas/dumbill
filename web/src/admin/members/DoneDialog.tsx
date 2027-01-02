"use client";

import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { receiptLink } from "../payments/receiptLink.ts";
import { Dialog } from "../ui/Dialog.tsx";
import "./members.css";

interface Props {
  title: string;
  /** Left out when no money was taken. */
  receiptNumber: string | null;
  onClose: () => void;
  children: ReactNode;
}

/** What just happened, with the receipt to print. */
export function DoneDialog({ title, receiptNumber, onClose, children }: Props) {
  return createPortal(
    <Dialog title={title} onClose={onClose}>
      <div className="gym-form" role="status">
        {children}
        {receiptNumber ? (
          <p>
            Receipt <strong>{receiptNumber}</strong>
          </p>
        ) : null}
      </div>
      <div className="gym-row">
        {receiptNumber ? (
          <a className="gym-btn gym-btn--main" href={receiptLink(receiptNumber)} target="_blank" rel="noopener">
            Print receipt
          </a>
        ) : null}
        <button type="button" className="gym-btn" onClick={onClose}>
          Done
        </button>
      </div>
    </Dialog>,
    document.body,
  );
}
