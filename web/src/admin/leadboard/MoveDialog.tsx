"use client";

import { toast } from "@payloadcms/ui";
import { useState } from "react";
import { LOST_REASON_OPTIONS } from "../../collections/fields.ts";
import { addDays } from "../../lib/dates.ts";
import type { Day } from "../../lib/types.ts";
import type { Lead } from "../../payload-types.ts";
import { Choice } from "../members/Choice.tsx";
import { FormDialog } from "../members/FormDialog.tsx";
import { BUTTON } from "../ui/button.ts";
import { Dialog } from "../ui/Dialog.tsx";
import { shortDay } from "../ui/format.ts";
import { STAGES, stageLabel, type Card, type Stage } from "./board.ts";
import { saveLead } from "./saveLead.ts";

interface Props {
  lead: Card;
  today: Day;
  /** Joining needs a plan and a payment, so it has its own dialog. */
  onJoin: () => void;
  onSaved: () => void;
  onClose: () => void;
}

/** Moves a lead to another stage. A trial needs its day and a lost lead its reason; the rest move at once. */
export function MoveDialog({ lead, today, onJoin, onSaved, onClose }: Props) {
  const [asking, setAsking] = useState<"trial" | "lost" | null>(null);
  const [trialOn, setTrialOn] = useState(lead.trialOn && lead.trialOn >= today ? lead.trialOn : "");
  const [reason, setReason] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function move(data: Partial<Lead> & { stage: Stage }) {
    const saved = await saveLead(data, lead.id);
    const next = data.followUpOn ? ` Next follow-up ${shortDay(data.followUpOn)}.` : "";
    toast.success(`${saved.name} moved to ${stageLabel(saved.stage)}.${next}`);
    onSaved();
    onClose();
  }

  async function choose(stage: Stage) {
    if (stage === "joined") return onJoin();
    if (stage === "trial" || stage === "lost") return setAsking(stage);
    setBusy(true);
    setError(null);
    try {
      // A date that has come or gone would keep the lead on today's list. Two days on is what a message or call sets too.
      const due = !lead.followUpOn || lead.followUpOn <= today;
      await move({
        stage,
        ...(due ? { followUpOn: stage === "contacted" ? addDays(today, 2) : today } : {}),
        ...(lead.stage === "lost" ? { lostReason: null } : {}),
        // A trial still ahead is called off. Left in place, the follow-up list would ask whether they came.
        ...(lead.trialOn && lead.trialOn > today ? { trialOn: null } : {}),
      });
    } catch (refused) {
      setError((refused as Error).message);
      setBusy(false);
    }
  }

  if (asking === "trial") {
    return (
      <FormDialog
        title={`Book a free trial for ${lead.name}`}
        submitLabel="Book the trial"
        onSubmit={async () => {
          if (!trialOn) throw new Error("Pick the day of the free trial.");
          if (trialOn < today) throw new Error("Pick today or a later day.");
          await move({ stage: "trial", trialOn, followUpOn: trialOn, ...(lead.stage === "lost" ? { lostReason: null } : {}) });
        }}
        onClose={onClose}
      >
        <label className="gym-field">
          <span className="gym-label">Day of the free trial</span>
          <input className="gym-input" type="date" min={today} value={trialOn} onChange={(event) => setTrialOn(event.target.value)} />
        </label>
        <p className="gym-note">The next follow-up is set for the same day, to ask how it went.</p>
      </FormDialog>
    );
  }

  if (asking === "lost") {
    return (
      <FormDialog
        title={`Why was ${lead.name} lost?`}
        submitLabel="Move to Lost"
        onSubmit={async () => {
          if (!reason) throw new Error("Choose a reason.");
          await move({ stage: "lost", lostReason: reason as Lead["lostReason"] });
        }}
        onClose={onClose}
      >
        <Choice label="Reason" options={LOST_REASON_OPTIONS} value={reason} onChange={setReason} />
      </FormDialog>
    );
  }

  return (
    <Dialog title={`Move ${lead.name} to`} onClose={onClose}>
      <div className="lb-moves">
        {STAGES.filter(({ value }) => value !== lead.stage || value === "trial").map(({ value, label }) => (
          <button key={value} type="button" className={`${BUTTON} gym-wide`} disabled={busy} onClick={() => choose(value)}>
            {value === lead.stage ? "Another trial day" : label}
          </button>
        ))}
      </div>
      {error ? (
        <p role="alert" className="gym-error">
          {error}
        </p>
      ) : null}
    </Dialog>
  );
}
