"use client";

import { toast, useFormModified } from "@payloadcms/ui";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition, type MouseEvent } from "react";
import { firstName } from "../../lib/attention.ts";
import type { Day } from "../../lib/types.ts";
import type { CheckInResult } from "../../server/actions.ts";
import { postAction } from "../ui/api.ts";
import { BUTTON, MAIN_BUTTON } from "../ui/button.ts";
import { longDay, rupees } from "../ui/format.ts";
import { WhatsAppButton, type WhatsAppProps } from "../ui/WhatsAppButton.tsx";
import type { PlanChoice } from "./choices.ts";
import { PauseDialog } from "./PauseDialog.tsx";
import { PaymentDialog, type Unpaid } from "./PaymentDialog.tsx";
import { RenewDialog } from "./RenewDialog.tsx";

interface Props {
  member: { id: string; name: string };
  today: Day;
  planEndsOn: Day | null;
  paused: boolean;
  /** What only the owner, manager and front desk work with. Null for a trainer. */
  desk: { plans: PlanChoice[]; unpaid: Unpaid | null; dueAmount: number } | null;
  whatsApp: WhatsAppProps;
}

export function MemberActions({ member, today, planEndsOn, paused, desk, whatsApp }: Props) {
  const router = useRouter();
  const [refreshing, startRefresh] = useTransition();
  const refresh = () => startRefresh(() => router.refresh());
  const unsaved = useRefreshAfterSave();
  const [dialog, setDialog] = useState<"renew" | "payment" | "pause" | null>(null);
  const [busy, setBusy] = useState(false);
  const first = firstName(member.name);
  const current = planEndsOn !== null && planEndsOn >= today;
  // A trainer has no Renew button, so there checking in stays the main action.
  const lapsed = desk !== null && !current;
  const waiting = busy || refreshing;
  const close = () => setDialog(null);

  // Presses are ignored until the new figures are in. Disabling the buttons instead would take the keyboard focus away.
  function holdWhileWaiting(event: MouseEvent) {
    if (!waiting) return;
    event.preventDefault();
    event.stopPropagation();
  }

  async function act(work: () => Promise<void>) {
    setBusy(true);
    try {
      await work();
      refresh();
    } catch (reason) {
      toast.error((reason as Error).message);
    }
    setBusy(false);
  }

  const checkIn = () =>
    act(async () => {
      const result = await postAction<CheckInResult>("check-in", { memberId: member.id });
      if (result.already) toast.info(`${first} is already checked in today.`);
      else toast.success(`${first} is checked in.${result.resumed ? " The pause has ended." : ""}`);
      if (result.expired) toast.warning("This plan has ended.");
      if (desk && result.dueAmount > 0) toast.warning(`${rupees(result.dueAmount)} is still due.`);
    });

  const resume = () =>
    act(async () => {
      const { planEndsOn: endsOn } = await postAction<{ planEndsOn: Day }>("resume", { memberId: member.id });
      toast.success(`The pause has ended. The plan now ends on ${longDay(endsOn)}.`);
    });

  return (
    <div>
      {/* Off while the form below has unsaved changes, which a refresh would throw away. */}
      <fieldset className="gym-actions" disabled={unsaved} aria-busy={waiting} onClickCapture={holdWhileWaiting}>
        <button type="button" className={lapsed ? BUTTON : MAIN_BUTTON} onClick={checkIn}>
          Check in
        </button>
        {desk ? (
          <>
            <button type="button" className={lapsed ? MAIN_BUTTON : BUTTON} onClick={() => setDialog("renew")}>
              Renew
            </button>
            <button type="button" className={BUTTON} onClick={() => setDialog("payment")}>
              Take payment
            </button>
            {paused ? (
              <button type="button" className={BUTTON} onClick={resume}>
                End pause
              </button>
            ) : current ? (
              <button type="button" className={BUTTON} onClick={() => setDialog("pause")}>
                Pause
              </button>
            ) : null}
          </>
        ) : null}
        <WhatsAppButton {...whatsApp} />
      </fieldset>
      {unsaved ? <p className="gym-note">Save your changes below first. Then these buttons work again.</p> : null}

      {desk && dialog === "renew" ? (
        <RenewDialog member={member} plans={desk.plans} today={today} planEndsOn={planEndsOn} onSaved={refresh} onClose={close} />
      ) : null}
      {desk && dialog === "payment" ? (
        <PaymentDialog member={member} unpaid={desk.unpaid} dueAmount={desk.dueAmount} onSaved={refresh} onClose={close} />
      ) : null}
      {dialog === "pause" && planEndsOn ? (
        <PauseDialog member={member} today={today} planEndsOn={planEndsOn} onSaved={refresh} onClose={close} />
      ) : null}
    </div>
  );
}

/** True while the form on this page has unsaved changes. Once they are saved, the summary is loaded again. */
function useRefreshAfterSave(): boolean {
  const router = useRouter();
  const modified = useFormModified();
  const was = useRef(modified);
  useEffect(() => {
    if (was.current && !modified) router.refresh();
    was.current = modified;
  }, [modified, router]);
  return modified;
}
