import { firstName, type AttentionItem } from "../../lib/attention.ts";
import type { GymSettings, GymToday } from "../data.ts";
import { whatsAppFor } from "../ui/contact.ts";
import type { WhatsAppProps } from "../ui/WhatsAppButton.tsx";

interface Person {
  id: string;
  name: string;
  phone: string;
  messagesOk: boolean;
  under18: boolean;
}

/** The message from today's follow-up list when the member is on it. Otherwise a plain greeting. */
export function memberWhatsApp(member: Person, item: AttentionItem | undefined, gym: GymToday, settings: GymSettings): WhatsAppProps {
  if (item) return whatsAppFor(item, gym, settings);
  return {
    name: member.name,
    phone: member.phone,
    message: `Hi ${firstName(member.name)}, this is ${settings.name}.`,
    purpose: "other",
    consent: { messagesOk: member.messagesOk, under18: member.under18 },
    demoNumber: settings.demoWhatsappNumber,
    log: { memberId: member.id, kind: "other" },
  };
}
