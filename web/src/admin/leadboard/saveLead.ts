import type { Lead } from "../../payload-types.ts";
import { send } from "../ui/api.ts";

/**
 * Adds a lead, or changes the one with this id, through Payload's own API, where the stage rules
 * of the Leads collection apply. Throws an Error with the server's own sentence when it refuses.
 */
export async function saveLead(data: Partial<Lead>, id?: string): Promise<Lead> {
  // Saving the same change twice is harmless, and a second lead with the same number is refused.
  const { doc } = await send<{ doc: Lead }>(id ? "PATCH" : "POST", `/api/leads${id ? `/${id}` : ""}?depth=0`, data, "Pressing again is safe.");
  return doc;
}
