"use client";

import { useState } from "react";
import type { PlanChoice, TrainerChoice } from "./choices.ts";
import { JoinDialog } from "./JoinDialog.tsx";

export function NewMember({ plans, trainers }: { plans: PlanChoice[]; trainers: TrainerChoice[] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="gym-btn gym-btn--main" onClick={() => setOpen(true)}>
        New member
      </button>
      {open ? <JoinDialog plans={plans} trainers={trainers} onClose={() => setOpen(false)} /> : null}
    </>
  );
}
