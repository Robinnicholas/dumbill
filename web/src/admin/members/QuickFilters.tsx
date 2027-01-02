"use client";

import { useListQuery } from "@payloadcms/ui";
import type { Where } from "payload";
import { useEffect, useEffectEvent, type ReactNode } from "react";
import { FoldedFilters } from "../ui/FoldedFilters.tsx";
import { count } from "../ui/format.ts";
import type { ShownGroup } from "./quickFilters.ts";
import "./members.css";

/** The row of quick filters above a list. `children` sit at the end of the row. */
export function QuickFilters({ groups, children }: { groups: ShownGroup[]; children?: ReactNode }) {
  const { refineListData } = useListQuery();
  const show = (where: Where) => void refineListData({ where });

  // The people on a filter such as "slipping" change during the day. Bring an older link up to date.
  const outdated = groups.flatMap((group) => group.filters).find((filter) => filter.outdated);
  const bringUpToDate = useEffectEvent(show);
  useEffect(() => {
    if (outdated) bringUpToDate(outdated.where);
  }, [outdated]);

  return (
    <div className="gym-filters">
      <FoldedFilters />
      <div className="gym-filters__groups">
        {groups.map((group) => (
          <div key={group.name} className="gym-chips" role="group" aria-label={group.name}>
            {group.filters.map((filter) => (
              <button
                key={filter.key}
                type="button"
                className="gym-chip"
                aria-pressed={filter.active}
                onClick={() => show(filter.active ? group.cleared : filter.where)}
              >
                {filter.label} <span className="gym-chip__count">{count(filter.count)}</span>
              </button>
            ))}
          </div>
        ))}
      </div>
      {children}
    </div>
  );
}
