"use client";

import { toast } from "@payloadcms/ui";
import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { firstName } from "../../lib/attention.ts";
import { addDays, plural } from "../../lib/dates.ts";
import { wholeNumber } from "../../lib/numbers.ts";
import type { ContactKind, Day, Reply } from "../../lib/types.ts";
import { Choice } from "../members/Choice.tsx";
import { FormDialog } from "../members/FormDialog.tsx";
import { postAction } from "../ui/api.ts";
import { Dialog } from "../ui/Dialog.tsx";
import { longDay } from "../ui/format.ts";
import { SLIPPING } from "./topics.ts";

export interface Person {
  id: string;
  name: string;
  /** The first name of their trainer, who gets a call-back. */
  trainer: string;
  /** False when the plan has ended or is paused already. */
  canPause: boolean;
}

/** The call being noted. Left out when a member answers a message that is in the log already. */
export interface Call {
  kind: ContactKind;
  step?: string;
  taskId?: string;
}

interface Props {
  person: Person;
  today: Day;
  call?: Call;
  /** Something was saved, so the list behind needs to be loaded again. */
  onSaved: () => void;
  onClose: () => void;
}

/** What the member said. Each answer has its effect at once. */
export function ReplyDialog({ person, today, call, onSaved, onClose }: Props) {
  const [pausing, setPausing] = useState(false);
  const [callNoted, setCallNoted] = useState(false);
  const [busy, setBusy] = useState(false);
  /** Set at once, unlike `busy`: presses in the same instant would all note the call. */
  const saving = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const first = firstName(person.name);
  const slipping = !call || SLIPPING.includes(call.kind);
  const callBack = call?.kind === "task";

  function close() {
    // The call went into the log although the answer was refused.
    if (callNoted) onSaved();
    onClose();
  }

  async function save(reply: Reply | null, pauseDays?: number) {
    if (call && !callNoted) {
      // Nobody picked up: a call-back stays open until somebody does.
      const about: Call = reply === "no-answer" ? { ...call, taskId: undefined } : call;
      await postAction("contact", { memberId: person.id, channel: "call", ...about });
      setCallNoted(true);
    }
    if (reply) await postAction("outcome", { memberId: person.id, reply, pauseDays });
    toast.success(confirmation(reply, pauseDays));
    onSaved();
    onClose();
  }

  function confirmation(reply: Reply | null, pauseDays = 0): string {
    if (reply === "coming") return `Noted: ${first} is coming. No follow-up about missed days for three days.`;
    if (reply === "pause") return `${first}'s plan is paused for ${plural(pauseDays, "day")}, until ${longDay(addDays(today, pauseDays - 1))}.`;
    if (reply === "call-me") return `Call-back added for ${person.trainer}.`;
    if (reply === "no-answer") return slipping || callBack ? `No answer noted. ${first} is back on the list tomorrow.` : `No answer noted. ${first} stays on the list.`;
    return `Call with ${first} noted.`;
  }

  async function choose(reply: Reply | null) {
    if (saving.current) return;
    saving.current = true;
    setBusy(true);
    setError(null);
    try {
      await save(reply);
    } catch (reason) {
      setError((reason as Error).message);
      setBusy(false);
      saving.current = false;
    }
  }

  if (pausing) return <PauseDays first={first} today={today} onPause={(days) => save("pause", days)} onClose={close} />;

  // At the end of the page, so that the row it was opened from does not style it.
  return createPortal(
    <Dialog title={`What did ${first} say?`} onClose={close}>
      {call ? <p className="gym-note">Your choice notes the call as well.</p> : null}
      <div className="fu-replies">
        {slipping || callBack ? (
          <Answer label="Coming back" effect="No follow-up about missed days for three days." disabled={busy} onClick={() => choose("coming")} />
        ) : null}
        {(slipping || callBack) && person.canPause ? (
          <Answer label="Wants a pause" effect="You choose how many days. They are added to the end of the plan." disabled={busy} onClick={() => setPausing(true)} />
        ) : null}
        {slipping ? (
          <Answer label="Wants a call" effect={`Adds a call-back for ${person.trainer}.`} disabled={busy} onClick={() => choose("call-me")} />
        ) : null}
        {call ? (
          <>
            <Answer
              label="We spoke"
              effect={callBack ? "Notes the call and ticks off the call-back." : "Notes the call and takes this reason off the list."}
              disabled={busy}
              onClick={() => choose(null)}
            />
            <Answer
              label="No answer"
              effect={slipping || callBack ? "Back on the list tomorrow." : "Notes that you tried. The row stays on the list."}
              disabled={busy}
              onClick={() => choose("no-answer")}
            />
          </>
        ) : null}
      </div>
      {error ? (
        <p role="alert" className="gym-error">
          {error}
        </p>
      ) : null}
    </Dialog>,
    document.body,
  );
}

function Answer({ label, effect, disabled, onClick }: { label: string; effect: string; disabled: boolean; onClick: () => void }) {
  return (
    <button type="button" className="gym-chip fu-reply" disabled={disabled} onClick={onClick}>
      {label}
      <span className="gym-note">{effect}</span>
    </button>
  );
}

function PauseDays({ first, today, onPause, onClose }: { first: string; today: Day; onPause: (days: number) => Promise<void>; onClose: () => void }) {
  const [days, setDays] = useState("14");
  const wanted = wholeNumber(days) ?? 0;
  const valid = wanted >= 1 && wanted <= 90;

  return (
    <FormDialog
      title={`Pause ${first}'s plan`}
      submitLabel="Pause plan"
      onSubmit={async () => {
        if (!valid) throw new Error("Choose from 1 to 90 days.");
        await onPause(wanted);
      }}
      onClose={onClose}
    >
      <Choice
        label="For how long?"
        options={["7", "14", "30"].map((usual) => ({ value: usual, label: `${usual} days` }))}
        value={days}
        onChange={setDays}
      />
      <label className="gym-field">
        <span className="gym-label">Days, counting today</span>
        <input className="gym-input" inputMode="numeric" value={days} onChange={(event) => setDays(event.target.value)} />
      </label>
      {valid ? <p className="gym-note">Paused until {longDay(addDays(today, wanted - 1))}. These days are added to the end of the plan.</p> : null}
    </FormDialog>
  );
}
