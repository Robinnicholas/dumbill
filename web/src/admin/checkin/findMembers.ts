import { isMatch, phoneDigits, tidySearch } from "../../lib/search.ts";
import type { Day } from "../../lib/types.ts";

/** A member as the search shows them. */
export interface Found {
  id: string;
  name: string;
  phone: string;
  plan: string | null;
  planEndsOn: Day | null;
  /** Missing for a trainer: the server does not send it to them. */
  dueAmount?: number;
}

export interface Matches {
  text: string;
  /** The first few, by name. */
  members: Found[];
  total: number;
  /** The server had more than it sent, so there can be matches beyond these. */
  more: boolean;
}

const SHOWN = 8;
/** The server also finds letters inside a word, and those are dropped here. So it sends far more than are shown. */
const FETCHED = 500;
const FIELDS: (keyof Found)[] = ["name", "phone", "plan", "planEndsOn", "dueAmount"];

/** Members of this gym by name or phone. Payload limits the answer to what the signed-in person may read. */
export async function findMembers(text: string, signal?: AbortSignal): Promise<Matches> {
  const query = new URLSearchParams({ depth: "0", limit: String(FETCHED), sort: "name" });
  const digits = phoneDigits(text);
  if (digits) query.set("where[phone][contains]", digits);
  else query.set("where[name][like]", tidySearch(text));
  for (const field of FIELDS) query.set(`select[${field}]`, "true");

  let response: Response;
  try {
    response = await fetch(`/api/members?${query}`, { credentials: "include", signal });
  } catch (reason) {
    if (signal?.aborted) throw reason;
    throw new Error("Could not reach the server. Check the connection and try again.");
  }
  if (response.status === 401 || response.status === 403) throw new Error("You are signed out. Reload the page and sign in again.");
  if (!response.ok) throw new Error("The search did not work. Please try again.");
  const { docs, totalDocs } = (await response.json()) as { docs: Found[]; totalDocs: number };
  const members = docs.filter((member) => isMatch(member, text));
  return { text, members: members.slice(0, SHOWN), total: members.length, more: totalDocs > docs.length };
}

/** The one member meant, when there is no doubt. */
export function onlyMatch({ members, total, more }: Matches): Found | null {
  return total === 1 && !more ? members[0] : null;
}
