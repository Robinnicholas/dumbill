import Link from "next/link";
import type { DefaultServerCellComponentProps } from "payload";
import { gymIdOf, idOf } from "../../access/gym.ts";
import { firstName } from "../../lib/attention.ts";
import { longDay } from "../../lib/dates.ts";
import type { Day } from "../../lib/types.ts";
import type { Lead } from "../../payload-types.ts";
import { loadGymSettings, loadGymToday } from "../data.ts";
import { whatsAppFor } from "../ui/contact.ts";
import { WhatsAppButton } from "../ui/WhatsAppButton.tsx";

/** The WhatsApp button in the leads list. Payload also renders it on the lead's page, where there is no row. */
export async function LeadWhatsAppCell({ payload, rowData }: Partial<DefaultServerCellComponentProps>) {
  if (!payload || !rowData) return null;
  const lead = rowData as Lead;
  // Once they join, what they agreed to is on the member record, so they are messaged from there.
  if (lead.member) return <Link href={`/admin/collections/members/${idOf(lead.member)}`}>Member page</Link>;

  const [gym, settings] = await Promise.all([
    loadGymToday(payload, gymIdOf({ gym: lead.gym }), true),
    loadGymSettings(payload, gymIdOf({ gym: lead.gym })),
  ]);
  const item = gym.bySubject.get(lead.id);
  const props = item
    ? whatsAppFor(item, gym, settings)
    : {
        name: lead.name,
        phone: lead.phone,
        message: messageFor(lead, settings.name, gym.today),
        purpose: "enquiry" as const,
        demoNumber: settings.demoWhatsappNumber,
        log: { leadId: lead.id, kind: "enquiry" as const },
      };
  return <WhatsAppButton {...props} variant="small" />;
}

/** For a lead with no follow-up due today. */
function messageFor(lead: Lead, gym: string, today: Day): string {
  const hello = `Hi ${firstName(lead.name)}`;
  if (lead.stage === "trial" && lead.trialOn && lead.trialOn >= today) {
    return `${hello}, your free session at ${gym} is on ${longDay(lead.trialOn)}. See you there.`;
  }
  if (lead.stage === "lost") return `${hello}, this is ${gym}.`;
  return `${hello}, thanks for asking about ${gym}. Your first session is free. Which day suits you this week?`;
}
