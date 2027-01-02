"use client";

import { Link } from "@payloadcms/ui";
import { useRouter } from "next/navigation";
import { useEffect, useEffectEvent, useRef, useState, useTransition, type ReactNode } from "react";
import type { Day } from "../../lib/types.ts";
import type { PlanChoice, TrainerChoice } from "../members/choices.ts";
import { JoinDialog } from "../members/JoinDialog.tsx";
import { count } from "../ui/format.ts";
import { AddLeadDialog } from "./AddLeadDialog.tsx";
import { CLOSED_DAYS, fullList, inStage, isOpen, STAGES, type BoardFilters, type Card, type Stage } from "./board.ts";
import { FollowUpDialog } from "./FollowUpDialog.tsx";
import { LeadCard } from "./LeadCard.tsx";
import { MoveDialog } from "./MoveDialog.tsx";

const SHOWN_CLOSED = 8;

const EMPTY: Record<Stage, string> = {
  new: "No new enquiries.",
  contacted: "Nobody is being followed up.",
  trial: "No free trial is booked.",
  joined: `Nobody joined in the last ${CLOSED_DAYS} days.`,
  lost: `Nobody was lost in the last ${CLOSED_DAYS} days.`,
};

interface Props {
  leads: Card[];
  today: Day;
  filters: BoardFilters;
  /** What is needed to change leads. Null for a trainer, who only reads them. */
  desk: { staffId: string; plans: PlanChoice[]; trainers: TrainerChoice[]; whatsApp: Record<string, ReactNode> } | null;
  children: ReactNode;
}

type Open = { what: "add" } | { what: "move" | "follow-up" | "join"; lead: Card };

/**
 * The stages side by side. The dialogs belong to the board and not to a card: a card moves to
 * another column as soon as its lead is saved, and the receipt has to stay open after that.
 */
export function Board({ leads, today, filters, desk, children }: Props) {
  const router = useRouter();
  const [refreshing, startRefresh] = useTransition();
  const [open, setOpen] = useState<Open | null>(null);
  const handled = useRef<string | null>(null);
  const refresh = () => startRefresh(() => router.refresh());
  const close = () => setOpen(null);
  const filtered = Object.values(filters).some(Boolean);

  function show(what: "move" | "follow-up", lead: Card) {
    handled.current = lead.id;
    setOpen({ what, lead });
  }

  // A card that moved is drawn anew in its new column, which drops the keyboard focus it had.
  useEffect(() => {
    if (open || !handled.current || document.activeElement !== document.body) return;
    document.getElementById(`lead-${handled.current}`)?.focus({ preventScroll: true });
  }, [leads, open]);

  const board = useRef<HTMLDivElement>(null);
  /** The stages that can be read in full without scrolling. Null until the board is measured. */
  const [inView, setInView] = useState<Stage[] | null>(null);
  const moreToTheRight = inView !== null && !inView.includes(STAGES.at(-1)!.value);

  function measure() {
    const { left, right } = board.current!.getBoundingClientRect();
    const seen = STAGES.filter(({ value }) => {
      const column = columnOf(value).getBoundingClientRect();
      return column.left >= left - 1 && column.right <= right + 1;
    }).map(({ value }) => value);
    setInView((before) => (before?.join() === seen.join() ? before : seen));
  }

  function scrollTo(stage: Stage, behavior: ScrollBehavior = "smooth") {
    const room = parseFloat(getComputedStyle(board.current!).paddingLeft);
    const distance = columnOf(stage).getBoundingClientRect().left - board.current!.getBoundingClientRect().left - room;
    board.current!.scrollBy({ left: distance, behavior });
  }

  // On a phone one stage fits. It opens on the first one with somebody in it, also after another search.
  const openOnSomebody = useEffectEvent(() => {
    const first = STAGES.find(({ value }) => inStage(leads, value).length > 0);
    const oneFits = board.current!.clientWidth < 2 * columnOf(STAGES[0].value).clientWidth;
    if (first && oneFits) scrollTo(first.value, "instant");
    measure();
  });
  useEffect(() => openOnSomebody(), [filters.source, filters.owner, filters.q]);

  const resized = useEffectEvent(measure);
  useEffect(() => {
    const watcher = new ResizeObserver(() => resized());
    watcher.observe(board.current!);
    return () => watcher.disconnect();
  }, []);

  return (
    <div className="lb">
      <div className="lb-bar">
        {children}
        {desk ? (
          <button type="button" className="gym-btn gym-btn--main" onClick={() => setOpen({ what: "add" })}>
            New lead
          </button>
        ) : null}
      </div>

      <div className="gym-chips lb-stages" role="group" aria-label="Go to a stage">
        {STAGES.map(({ value, label }) => (
          <button key={value} type="button" className="gym-chip" aria-current={inView?.includes(value)} onClick={() => scrollTo(value)}>
            {label} <span className="gym-chip__count">{count(inStage(leads, value).length)}</span>
          </button>
        ))}
      </div>

      <div
        ref={board}
        className={moreToTheRight ? "lb-board lb-board--more" : "lb-board"}
        role="region"
        aria-label="Leads by stage"
        aria-busy={refreshing}
        tabIndex={0}
        onScroll={measure}
      >
        {STAGES.map(({ value: stage, label }) => {
          const all = inStage(leads, stage);
          const shown = isOpen(stage) ? all : all.slice(0, SHOWN_CLOSED);
          return (
            <section key={stage} className="lb-column" aria-labelledby={`stage-${stage}`}>
              <h2 id={`stage-${stage}`} className="gym-heading">
                {label} <span className="gym-chip__count">{count(all.length)}</span>
              </h2>
              {isOpen(stage) ? null : <p className="gym-note">In the last {CLOSED_DAYS} days</p>}
              {shown.length > 0 ? (
                <ul className="lb-cards">
                  {shown.map((lead) => (
                    <LeadCard
                      key={lead.id}
                      lead={lead}
                      today={today}
                      actions={
                        desk
                          ? {
                              whatsApp: desk.whatsApp[lead.id],
                              onMove: () => show("move", lead),
                              onFollowUp: () => show("follow-up", lead),
                            }
                          : undefined
                      }
                    />
                  ))}
                </ul>
              ) : (
                <p className="gym-note">{filtered ? "Nobody with these filters." : EMPTY[stage]}</p>
              )}
              {isOpen(stage) ? null : (
                <p className="gym-note">
                  {shown.length < all.length ? `The latest ${shown.length} are shown. ` : null}
                  <Link className="lb-change" href={fullList(stage, filters)} prefetch={false}>
                    All {label.toLowerCase()} leads
                  </Link>
                </p>
              )}
            </section>
          );
        })}
      </div>

      {open?.what === "move" ? (
        <MoveDialog lead={open.lead} today={today} onJoin={() => setOpen({ what: "join", lead: open.lead })} onSaved={refresh} onClose={close} />
      ) : null}
      {open?.what === "follow-up" ? <FollowUpDialog lead={open.lead} today={today} onSaved={refresh} onClose={close} /> : null}
      {desk && open?.what === "join" ? <JoinDialog key={open.lead.id} plans={desk.plans} trainers={desk.trainers} lead={open.lead} onClose={close} /> : null}
      {desk && open?.what === "add" ? <AddLeadDialog staffId={desk.staffId} onSaved={refresh} onClose={close} /> : null}
    </div>
  );
}

function columnOf(stage: Stage): HTMLElement {
  return document.getElementById(`stage-${stage}`)!.parentElement!;
}
