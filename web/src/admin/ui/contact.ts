import { firstName, type AttentionItem } from "../../lib/attention.ts";
import type { MessagePurpose } from "../../lib/whatsapp.ts";
import type { GymSettings, GymToday } from "../data.ts";
import type { WhatsAppProps } from "./WhatsAppButton.tsx";

const PURPOSE: Record<AttentionItem["kind"], MessagePurpose> = {
  missed: "absence",
  week: "absence",
  call: "absence",
  manager: "absence",
  expiry: "expiry",
  dues: "dues",
  enquiry: "enquiry",
  task: "other",
};

/** What the WhatsApp button needs for one row of the follow-up list, wherever that row is shown. */
export function whatsAppFor(item: AttentionItem, gym: GymToday, settings: GymSettings): WhatsAppProps {
  const member = item.subject.type === "member" ? gym.state.members.find((m) => m.id === item.subject.id) : undefined;
  return {
    name: item.name,
    phone: item.phone,
    message: item.message || `Hi ${firstName(item.name)}, this is ${gym.names.gym}.`,
    purpose: PURPOSE[item.kind],
    consent: member ? { messagesOk: member.messagesOk, under18: member.under18 } : undefined,
    demoNumber: settings.demoWhatsappNumber,
    log: member
      ? { memberId: member.id, kind: item.kind, step: item.step, taskId: item.taskId }
      : { leadId: item.subject.id, kind: "enquiry" },
  };
}
