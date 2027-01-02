// The WhatsApp button only opens a chat with the message typed in. Nothing is sent
// from here, so the log says "opened in WhatsApp", never "sent".

export type MessagePurpose = "absence" | "expiry" | "dues" | "enquiry" | "other";

export interface Consent {
  messagesOk: boolean;
  under18: boolean;
}

/** Why a member may not be messaged for this purpose, or null when they may. */
export function whatsappBlock(member: Consent, purpose: MessagePurpose): string | null {
  if (!member.messagesOk) return "This member has not agreed to messages.";
  if (member.under18 && purpose === "absence") return "Under 18: no follow-ups about missed days.";
  return null;
}

/**
 * The number a chat opens with. Invented members' numbers start with 5 and reach nobody,
 * so a presenter can set the gym's demo number and every button opens a chat with that instead.
 */
export function whatsappNumber(phone: string, demoNumber?: string | null): { digits: string; demo: boolean } {
  return { digits: `91${demoNumber || phone}`, demo: !!demoNumber };
}

export function whatsappLink(digits: string, message: string): string {
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}
