import type { AdminViewServerProps } from "payload";
import type { ReactNode } from "react";
import { DESK_ROLES, hasRole, idOf } from "../../access/gym.ts";
import { SOURCE_OPTIONS } from "../../collections/fields.ts";
import { indiaDay } from "../../lib/india.ts";
import type { Lead } from "../../payload-types.ts";
import { Board } from "../leadboard/Board.tsx";
import { boardQuery, isOpen, readSearch, type Card } from "../leadboard/board.ts";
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
  const search = readSearch(view.searchParams ?? {});
  const asUser = { depth: 0, pagination: false, overrideAccess: false, user } as const;
  const [leads, choices] = await Promise.all([
    payload.find({ collection: "leads", where: boardQuery(search, today), ...asUser }),
    hasRole(user, DESK_ROLES) ? loadJoinChoices(payload, user) : null,
  ]);
  const whatsApp: Record<string, ReactNode> = {};
  if (choices) {
    for (const lead of leads.docs) {
      if (isOpen(lead.stage)) whatsApp[lead.id] = <LeadWhatsAppCell payload={payload} rowData={lead} />;
    }
  }

  return (
    <AdminPage view={view} title="Lead board">
      <Board
        leads={leads.docs.map((lead) => cardOf(lead))}
        today={today}
        search={search}
        desk={choices ? { staffId: user.id, ...choices, whatsApp } : null}
      >
        <Filters key={search} search={search} />
      </Board>
    </AdminPage>
  );
}

function cardOf(lead: Lead): Card {
  return {
    id: lead.id,
    name: lead.name,
    phone: lead.phone,
    stage: lead.stage,
    source: SOURCE_OPTIONS.find((option) => option.value === lead.source)?.label ?? lead.source,
    enquiredOn: lead.enquiredOn ?? null,
    followUpOn: lead.followUpOn ?? null,
    trialOn: lead.trialOn ?? null,
    closedOn: lead.closedOn ?? null,
    lostReason: lead.lostReason ?? null,
    memberId: lead.member ? idOf(lead.member) : null,
  };
}
