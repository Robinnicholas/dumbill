import { isPaused } from "../../lib/attention.ts";
import type { GymToday } from "../data.ts";
import type { Person } from "./ReplyDialog.tsx";

/** What the question "what did they say?" needs to know about a member. */
export function personOf(memberId: string, { state, names, today }: GymToday): Person {
  const member = state.members.find((one) => one.id === memberId)!;
  return {
    id: member.id,
    name: member.name,
    trainer: names.trainer(member.trainerId).name,
    canPause: member.expiresOn >= today && !isPaused(member, today),
  };
}
