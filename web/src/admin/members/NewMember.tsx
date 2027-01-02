"use client";

import { useState } from "react";
import { MAIN_BUTTON } from "../ui/button.ts";
import type { PlanChoice, TrainerChoice } from "./choices.ts";
import { JoinDialog } from "./JoinDialog.tsx";

export function NewMember({ plans, trainers }: { plans: PlanChoice[]; trainers: TrainerChoice[] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={MAIN_BUTTON} onClick={() => setOpen(true)}>
        New member
      </button>
      {open ? <JoinDialog plans={plans} trainers={trainers} onClose={() => setOpen(false)} /> : null}
    </>
  );
}
