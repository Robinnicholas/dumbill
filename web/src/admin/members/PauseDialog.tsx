"use client";

import { toast } from "@payloadcms/ui";
import { useState } from "react";
import { addDays, plural } from "../../lib/dates.ts";
import { wholeNumber } from "../../lib/numbers.ts";
import type { Day } from "../../lib/types.ts";
import { postAction } from "../ui/api.ts";
import { longDay } from "../ui/format.ts";
import { FormDialog } from "./FormDialog.tsx";

const USUAL = [7, 14, 30];

interface Props {
  member: { id: string; name: string };
  today: Day;
  planEndsOn: Day;
  /** Something was saved, so the page behind needs its new figures. */
  onSaved: () => void;
  onClose: () => void;
}

/** Stops the clock on a plan from today. */
export function PauseDialog({ member, today, planEndsOn, onSaved, onClose }: Props) {
  const [days, setDays] = useState("14");
  const wanted = wholeNumber(days) ?? 0;
  const valid = wanted >= 1 && wanted <= 90;

  async function pause() {
    if (!valid) throw new Error("Choose from 1 to 90 days.");
    const { until, planEndsOn: endsOn } = await postAction<{ until: Day; planEndsOn: Day }>("pause", {
      memberId: member.id,
      days: wanted,
    });
    toast.success(`Paused until ${longDay(until)}. The plan now ends on ${longDay(endsOn)}.`);
    onClose();
    onSaved();
  }

  return (
    <FormDialog title={`Pause ${member.name}'s plan`} submitLabel="Pause plan" onSubmit={pause} onClose={onClose}>
      <p className="gym-note">Paused days are added to the end of the plan, and no follow-ups come up. Checking in ends the pause.</p>
      <div className="gym-row">
        {USUAL.map((usual) => (
          <button
            key={usual}
            type="button"
            className="gym-chip"
            aria-pressed={wanted === usual}
            onClick={() => setDays(String(usual))}
          >
            {plural(usual, "day")}
          </button>
        ))}
      </div>
      <label className="gym-field">
        <span className="gym-label">Days, counting today</span>
        <input className="gym-input" inputMode="numeric" value={days} onChange={(event) => setDays(event.target.value)} />
      </label>
      {valid ? (
        <p className="gym-note">
          Paused until {longDay(addDays(today, wanted - 1))}. The plan will end on {longDay(addDays(planEndsOn, wanted))}.
        </p>
      ) : null}
    </FormDialog>
  );
}
