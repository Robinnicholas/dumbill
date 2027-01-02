import type { DefaultServerCellComponentProps } from "payload";
import { gymIdOf } from "../../access/gym.ts";
import type { Member } from "../../payload-types.ts";
import { loadGymSettings, loadGymToday } from "../data.ts";
import { WhatsAppButton } from "../ui/WhatsAppButton.tsx";
import { memberWhatsApp } from "./whatsApp.ts";
import { loadFollowUpsForCell } from "./followUpsForCell.ts";

/** The WhatsApp button in the members list. Payload also renders it on the member page, where there is no row. */
export async function WhatsAppCell({ payload, rowData }: Partial<DefaultServerCellComponentProps>) {
  if (!payload || !rowData) return null;
  const { id, gym: gymId, name, phone, messagesOk, under18 } = rowData as Member;
  const [gym, settings, followUps] = await Promise.all([
    loadGymToday(payload, gymIdOf({ gym: gymId }), true),
    loadGymSettings(payload, gymIdOf({ gym: gymId })),
    loadFollowUpsForCell(payload),
  ]);
  const member = { id, name, phone, messagesOk: messagesOk === true, under18: under18 === true };
  return <WhatsAppButton {...memberWhatsApp(member, followUps.get(id), gym, settings)} variant="small" />;
}
