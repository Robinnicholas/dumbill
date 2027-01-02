"use client";

import { toast } from "@payloadcms/ui";
import { useState } from "react";
import { addDays } from "../../lib/dates.ts";
import type { Day } from "../../lib/types.ts";
import { Choice } from "../members/Choice.tsx";
import { FormDialog } from "../members/FormDialog.tsx";
import { shortDay } from "../ui/format.ts";
import type { Card } from "./board.ts";
import { saveLead } from "./saveLead.ts";

/** The day somebody should get back to this lead. */
export function FollowUpDialog({ lead, today, onSaved, onClose }: { lead: Card; today: Day; onSaved: () => void; onClose: () => void }) {
  const [day, setDay] = useState(lead.followUpOn && lead.followUpOn >= today ? lead.followUpOn : "");

  async function save() {
    if (!day) throw new Error("Pick a date.");
    if (day < today) throw new Error("Pick today or a later day.");
    await saveLead({ followUpOn: day }, lead.id);
    toast.success(`Next follow-up with ${lead.name}: ${shortDay(day)}.`);
    onSaved();
    onClose();
  }

  return (
    <FormDialog title={`Next follow-up with ${lead.name}`} submitLabel="Set the date" onSubmit={save} onClose={onClose}>
      <Choice
        label="When?"
        options={[
          { value: addDays(today, 1), label: "Tomorrow" },
          { value: addDays(today, 3), label: "In 3 days" },
          { value: addDays(today, 7), label: "In a week" },
        ]}
        value={day}
        onChange={setDay}
      />
      <label className="gym-field">
        <span className="gym-label">Or another day</span>
        <input className="gym-input" type="date" min={today} value={day} onChange={(event) => setDay(event.target.value)} />
      </label>
    </FormDialog>
  );
}
