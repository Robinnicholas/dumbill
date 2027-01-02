"use client";

import { toast } from "@payloadcms/ui";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { formatPhone } from "../../lib/actions.ts";
import { whatsAppDigits } from "./format.ts";
import {
  whatsappBlock,
  whatsappLink,
  whatsappNumber,
  type Consent,
  type MessagePurpose,
} from "../../lib/whatsapp.ts";
import { postAction } from "./api.ts";
import { Dialog } from "./Dialog.tsx";

export interface WhatsAppLog {
  memberId?: string;
  leadId?: string;
  /** What the message is about, as in the follow-up log. */
  kind: "missed" | "week" | "call" | "manager" | "expiry" | "dues" | "task" | "enquiry" | "other";
  step?: string;
  taskId?: string;
}

export interface WhatsAppProps {
  name: string;
  /** The person's own 10-digit number. */
  phone: string;
  /** The message suggested for this situation. Staff can change it before opening the chat. */
  message: string;
  purpose: MessagePurpose;
  /** A member's consent and age. Leave out for a lead, who wrote to the gym first. */
  consent?: Consent;
  /** The gym's demo number setting, if one is filled in. */
  demoNumber?: string | null;
  log: WhatsAppLog;
  label?: string;
  variant?: "plain" | "main" | "small";
}

/**
 * Opens a WhatsApp chat with the message typed in, in a new tab. Nothing is sent from
 * here: staff press send in WhatsApp themselves, and the log records "opened in WhatsApp".
 */
export function WhatsAppButton({ name, phone, message, purpose, consent, demoNumber, log, label = "WhatsApp", variant = "plain" }: WhatsAppProps) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(message);
  const blocked = consent ? whatsappBlock(consent, purpose) : null;
  const { digits, demo } = whatsappNumber(phone, demoNumber);
  const className = `gym-btn${variant === "main" ? " gym-btn--main" : variant === "small" ? " gym-btn--small" : ""}`;

  if (blocked) {
    return (
      <span className="gym-wa">
        <button type="button" className={className} disabled>
          <Icon />
          {label}
        </button>
        <span className="gym-wa__reason">{blocked}</span>
      </span>
    );
  }

  function opened() {
    setOpen(false);
    postAction("contact", { ...log, channel: "message" })
      .then(() => {
        toast.success(`Noted: opened in WhatsApp for ${name}.`);
        router.refresh();
      })
      .catch((error: Error) => toast.error(`The chat opened, but it could not be noted. ${error.message}`));
  }

  return (
    <span className="gym-wa">
      <button
        type="button"
        className={className}
        onClick={() => {
          setText(message);
          setOpen(true);
        }}
      >
        <Icon />
        {label}
      </button>
      {open ? (
        <Dialog title={`Message ${name}`} onClose={() => setOpen(false)}>
          <label className="gym-field">
            <span className="gym-label">Message</span>
            <textarea className="gym-textarea" value={text} onChange={(event) => setText(event.target.value)} />
          </label>
          <p className="gym-note">
            {demo ? (
              <>
                <span className="gym-badge gym-badge--p15">Demo number</span> Opens a chat with {whatsAppDigits(digits)}, not with {name}.
              </>
            ) : (
              <>Opens a chat with {formatPhone(phone)}. You press send in WhatsApp yourself.</>
            )}
          </p>
          <a
            className="gym-btn gym-btn--main gym-btn--wide"
            href={whatsappLink(digits, text)}
            target="_blank"
            rel="noopener noreferrer"
            onClick={opened}
          >
            <Icon />
            Open WhatsApp
          </a>
        </Dialog>
      ) : null}
    </span>
  );
}

function Icon() {
  return (
    <svg className="gym-wa__icon" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M3.2 16.8l1-3.4a7 7 0 1 1 2.6 2.5l-3.6.9z" />
      <path d="M7.5 7.4c.3 2.4 2.3 4.5 4.8 4.9" />
    </svg>
  );
}
