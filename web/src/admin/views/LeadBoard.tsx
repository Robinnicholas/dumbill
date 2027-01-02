import type { AdminViewServerProps } from "payload";
import type { ReactNode } from "react";
import { DESK_ROLES, hasRole, idOf } from "../../access/gym.ts";
import { SOURCE_OPTIONS } from "../../collections/fields.ts";
import { indiaDay } from "../../lib/india.ts";
import type { Lead } from "../../payload-types.ts";
import { Board } from "../leadboard/Board.tsx";
import { boardQuery, isOpen, readFilters, type Card } from "../leadboard/board.ts";
import { Filters } from "../leadboard/Filters.tsx";
import "../leadboard/leadboard.css";
import { LeadWhatsAppCell } from "../leads/LeadWhatsAppCell.tsx";
import { loadJoinChoices } from "../members/choices.ts";
import { AdminPage } from "../ui/Page.tsx";

/** Leads by stage, from the first enquiry to joined or lost. */
export async function LeadBoard(view: AdminViewServerProps) {
  const { payload, user } = view.initPageResult.req;
  // Signed out: the frame sends them to the login page.
  if (!user) {
    return (
      <AdminPage view={view} title="Lead board">
        {null}
      </AdminPage>
    );
  }
  const today = indiaDay();
  const filters = readFilters(view.searchParams ?? {});
  const asUser = { depth: 0, pagination: false, overrideAccess: false, user } as const;
  const [leads, staff, choices] = await Promise.all([
    payload.find({ collection: "leads", where: boardQuery(filters, today), ...asUser }),
    payload.find({ collection: "users", sort: "name", ...asUser }),
    hasRole(user, DESK_ROLES) ? loadJoinChoices(payload, user) : null,
  ]);
  const names = new Map(staff.docs.map(({ id, name }) => [id, name]));
  const whatsApp: Record<string, ReactNode> = {};
  if (choices) {
    for (const lead of leads.docs) {
      if (isOpen(lead.stage)) whatsApp[lead.id] = <LeadWhatsAppCell payload={payload} rowData={lead} />;
    }
  }

  return (
    <AdminPage view={view} title="Lead board" intro="Everybody who asked about the gym, from the first enquiry to joining.">
      <Board
        leads={leads.docs.map((lead) => cardOf(lead, names))}
        today={today}
        filters={filters}
        desk={choices ? { staffId: user.id, ...choices, whatsApp } : null}
      >
        <Filters key={filters.q} filters={filters} staff={staff.docs.map(({ id, name }) => ({ id, name }))} />
      </Board>
    </AdminPage>
  );
}

function cardOf(lead: Lead, names: Map<string, string>): Card {
  return {
    id: lead.id,
    name: lead.name,
    phone: lead.phone,
    stage: lead.stage,
    source: SOURCE_OPTIONS.find((option) => option.value === lead.source)?.label ?? lead.source,
    goal: lead.goal ?? null,
    enquiredOn: lead.enquiredOn ?? null,
    followUpOn: lead.followUpOn ?? null,
    trialOn: lead.trialOn ?? null,
    closedOn: lead.closedOn ?? null,
    lostReason: lead.lostReason ?? null,
    owner: lead.owner ? (names.get(idOf(lead.owner)) ?? null) : null,
    memberId: lead.member ? idOf(lead.member) : null,
  };
}
