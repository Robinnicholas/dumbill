"use client";

import { toast } from "@payloadcms/ui";
import { useState } from "react";
import { SOURCE_OPTIONS } from "../../collections/fields.ts";
import { cleanPhone } from "../../lib/actions.ts";
import { GOALS } from "../../lib/goals.ts";
import type { Lead } from "../../payload-types.ts";
import { Choice } from "../members/Choice.tsx";
import { FormDialog } from "../members/FormDialog.tsx";
import { shortDay } from "../ui/format.ts";
import { saveLead } from "./saveLead.ts";

/** Somebody who asked about the gym. Whoever adds them looks after them, until the lead's page says otherwise. */
export function AddLeadDialog({ staffId, onSaved, onClose }: { staffId: string; onSaved: () => void; onClose: () => void }) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [source, setSource] = useState<string | null>(null);
  const [goal, setGoal] = useState<string | null>(null);

  async function add() {
    if (!name.trim()) throw new Error("Enter their name.");
    if (!cleanPhone(phone)) throw new Error("Enter a 10-digit mobile number.");
    if (!source) throw new Error("Choose how they found the gym.");
    const lead = await saveLead({ name: name.trim(), phone, source: source as Lead["source"], goal: goal as Lead["goal"], owner: staffId });
    toast.success(`${lead.name} added.${lead.followUpOn ? ` First follow-up ${shortDay(lead.followUpOn)}.` : ""}`);
    onSaved();
    onClose();
  }

  return (
    <FormDialog title="New lead" submitLabel="Add lead" onSubmit={add} onClose={onClose}>
      <div className="gym-form__pair">
        <label className="gym-field">
          <span className="gym-label">Name</span>
          {/* The longest name a member can have, so that every lead can join under it. */}
          <input className="gym-input" autoComplete="off" maxLength={80} value={name} onChange={(event) => setName(event.target.value)} />
        </label>
        <label className="gym-field">
          <span className="gym-label">Mobile number</span>
          <input className="gym-input" type="tel" autoComplete="off" value={phone} onChange={(event) => setPhone(event.target.value)} />
        </label>
      </div>
      <Choice label="How did they find the gym?" options={SOURCE_OPTIONS} value={source} onChange={setSource} />
      <Choice label="What do they want? (if they said)" options={GOALS.map((value) => ({ value, label: value }))} value={goal} onChange={setGoal} />
    </FormDialog>
  );
}
