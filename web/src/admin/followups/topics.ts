import type { Role } from "../../access/gym.ts";
import { logContact } from "../../lib/actions.ts";
import { buildAttention, type AttentionItem } from "../../lib/attention.ts";
import type { ContactKind, GymState } from "../../lib/types.ts";
import type { GymToday } from "../data.ts";

// The two ways to narrow the follow-up list. Both live in the URL:
//   ?who=me | desk | owner | <trainer id>&about=slipping

/** The steps about missed training days. */
export const SLIPPING: ContactKind[] = ["missed", "week", "call", "manager"];

export const TOPICS = [
  { id: "slipping", label: "Slipping away", kinds: SLIPPING },
  { id: "call-backs", label: "Call-backs", kinds: ["task"] },
  { id: "ending", label: "Plans ending", kinds: ["expiry"] },
  { id: "money", label: "Money due", kinds: ["dues"] },
  { id: "leads", label: "Leads", kinds: ["enquiry"] },
] as const satisfies { id: string; label: string; kinds: AttentionItem["kind"][] }[];

export type Topic = (typeof TOPICS)[number]["id"];

export interface Choice {
  /** "all", "desk", "owner" or a trainer's id. */
  who: string;
  about: Topic | "all";
}

const PATH = "/admin/follow-ups";

function topicOf(kind: AttentionItem["kind"]): Topic {
  return TOPICS.find((topic) => (topic.kinds as readonly string[]).includes(kind))!.id;
}

/**
 * Everything a row is about. A row shows one reason first and the others under "also", without
 * their kind. So the first reason is marked as dealt with, and the rules say what comes next.
 */
export function topicsOf(item: AttentionItem, gym: GymToday): Set<Topic> {
  const topics = new Set([topicOf(item.kind)]);
  let left: GymState = { ...gym.state, members: gym.state.members.filter((member) => member.id === item.subject.id), enquiries: [] };
  let current = item;
  for (let more = item.also.length; more > 0; more--) {
    left = logContact(left, item.subject.id, { kind: current.kind as ContactKind, step: current.step, channel: "call" }, current.taskId);
    const [next] = buildAttention(left, gym.names);
    if (!next) break;
    topics.add(topicOf(next.kind));
    current = next;
  }
  return topics;
}

/** Whose rows are this person's own. A manager has none: the rules hand rows to trainers, the desk and the owner. */
export function ownRows(user: { id: string; role: Role }): string | null {
  if (user.role === "trainer") return user.id;
  if (user.role === "owner") return "owner";
  return user.role === "frontdesk" ? "desk" : null;
}

/** The topics this person's list can hold. Trainers see no money. */
export function topicsFor(role: Role) {
  return TOPICS.filter(({ id }) => id !== "money" || role !== "trainer");
}

/**
 * What the URL asks for. A trainer starts on their own rows, everybody else on the whole list, and so
 * does a link that names nobody in this gym.
 */
export function readChoice(
  params: Record<string, string | string[] | undefined>,
  user: { id: string; role: Role },
  actors: ReadonlyMap<string, string>,
): Choice {
  const own = ownRows(user) ?? "all";
  const start = user.role === "trainer" ? own : "all";
  const asked = typeof params.who === "string" ? params.who : "";
  const known = asked === "all" || actors.has(asked);
  const about = topicsFor(user.role).find((topic) => topic.id === params.about)?.id ?? "all";
  return { who: asked === "me" ? own : known ? asked : start, about };
}

export function linkTo(choice: Choice, own: string | null): string {
  const query = new URLSearchParams({ who: choice.who === own ? "me" : choice.who });
  if (choice.about !== "all") query.set("about", choice.about);
  return `${PATH}?${query}`;
}
