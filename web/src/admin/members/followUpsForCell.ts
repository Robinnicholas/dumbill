import { headers } from "next/headers";
import type { Payload } from "payload";
import { cache } from "react";
import { DESK_ROLES, gymIdOf, hasRole } from "../../access/gym.ts";
import type { AttentionItem } from "../../lib/attention.ts";
import type { User } from "../../payload-types.ts";
import { loadGymToday } from "../data.ts";

/** Today's follow-ups by member or lead id, as the signed-in person may see them. For list cells, which Payload does not tell who is signed in. */
export const loadFollowUpsForCell = cache(async (payload: Payload): Promise<Map<string, AttentionItem>> => {
  const { user } = await payload.auth({ headers: await headers() });
  if (!user) return new Map();
  const staff = user as User;
  return (await loadGymToday(payload, gymIdOf(staff), hasRole(staff, DESK_ROLES))).bySubject;
});
