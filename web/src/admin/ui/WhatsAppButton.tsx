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
import { BUTTON, MAIN_BUTTON } from "./button.ts";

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
}

/**
 * Opens a WhatsApp chat with the message typed in, in a new tab. Nothing is sent from
 * here: staff press send in WhatsApp themselves, and the log records "opened in WhatsApp".
 */
export function WhatsAppButton({ name, phone, message, purpose, consent, demoNumber, log, label = "WhatsApp" }: WhatsAppProps) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(message);
  const blocked = consent ? whatsappBlock(consent, purpose) : null;
  const { digits, demo } = whatsappNumber(phone, demoNumber);

  if (blocked) {
    return (
      <span className="gym-wa">
        <button type="button" className={BUTTON} disabled>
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
        className={BUTTON}
        onClick={() => {
          setText(message);
          setOpen(true);
        }}
      >
        {label}
      </button>
      {open ? (
        <Dialog title={`Message ${name}`} onClose={() => setOpen(false)}>
          <label className="gym-field">
            <span className="gym-label">Message</span>
            <textarea className="gym-textarea" value={text} onChange={(event) => setText(event.target.value)} />
          </label>
          <p className="gym-note">
            {demo
              ? `Demo number: opens a chat with ${whatsAppDigits(digits)}, not with ${name}.`
              : `Opens a chat with ${formatPhone(phone)}. You press send in WhatsApp yourself.`}
          </p>
          <a
            className={`${MAIN_BUTTON} gym-wide`}
            href={whatsappLink(digits, text)}
            target="_blank"
            rel="noopener noreferrer"
            onClick={opened}
          >
            Open WhatsApp
          </a>
        </Dialog>
      ) : null}
    </span>
  );
}
