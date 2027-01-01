"use client";

import Link from "next/link";
import { useState } from "react";
import { ContactSheet, ReplyButtons, replyToast } from "@/components/contact-sheet";
import { toast } from "@/components/toast";
import { button, Loading, Plate, Sheet } from "@/components/ui";
import { giveReward, recordReply } from "@/lib/actions";
import {
  buildAttention,
  cameBack,
  firstName,
  restingMembers,
  waitingForReply,
  type AttentionItem,
} from "@/lib/attention";
import { longDay, plural } from "@/lib/dates";
import { update, useGym } from "@/lib/store";
import { streakOf } from "@/lib/streak";
import type { Member } from "@/lib/types";

const SLIPPING = ["missed", "week", "call", "manager"];

export function Today() {
  const state = useGym();
  const [open, setOpen] = useState<AttentionItem | null>(null);
  const [answering, setAnswering] = useState<Member | null>(null);
  const [who, setWho] = useState("all");

  if (!state) return <Loading />;

  const items = buildAttention(state);
  const slipping = items.filter((i) => SLIPPING.includes(i.kind)).length;
  const resting = restingMembers(state).length;
  const waiting = waitingForReply(state);
  const back = cameBack(state);
  const people = [...new Map(items.map((i) => [i.who.id, i.who])).values()];
  const chosen = people.some((p) => p.id === who) ? who : "all";
  const shown = chosen === "all" ? items : items.filter((i) => i.who.id === chosen);
  const rewards = state.members.flatMap((m) =>
    m.under18 ? [] : streakOf(m, state.today).due.map((reward) => ({ member: m, reward })),
  );

  return (
    <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_17rem]">
      <div>
        <p className="text-sm text-steel">{longDay(state.today)}</p>
        <h1 className="display mt-1 text-[2rem] sm:text-4xl">
          {slipping === 0 ? "Nobody is slipping today" : `${plural(slipping, "member")} ${slipping === 1 ? "is" : "are"} slipping`}
        </h1>
        {resting > 0 ? (
          <p className="mt-2 max-w-prose text-steel">
            {resting} more {resting === 1 ? "has" : "have"} been away 2 days or longer, but those are their normal rest days. No
            message needed.
          </p>
        ) : null}

        {people.length > 1 ? (
          <div className="mt-6 flex flex-wrap gap-2" role="group" aria-label="Show tasks for">
            {[{ id: "all", name: "Everyone" }, ...people].map((p) => {
              const n = p.id === "all" ? items.length : items.filter((i) => i.who.id === p.id).length;
              return (
                <button
                  key={p.id}
                  type="button"
                  aria-pressed={chosen === p.id}
                  onClick={() => setWho(p.id)}
                  className={`min-h-10 rounded-full border px-3.5 text-sm font-semibold ${
                    chosen === p.id ? "border-ink bg-ink text-white" : "border-line bg-sheet text-steel hover:text-ink"
                  }`}
                >
                  {p.name} <span className="font-normal opacity-75">{n}</span>
                </button>
              );
            })}
          </div>
        ) : null}

        {shown.length === 0 ? (
          <p className="mt-6 rounded-xl border border-line bg-sheet p-6">
            The list is clear. New names appear here when someone misses a day they planned to train.
          </p>
        ) : (
          <ul className="mt-4 divide-y divide-line overflow-hidden rounded-xl border border-line bg-sheet">
            {shown.map((item) => (
              <li key={item.key} className="flex gap-4 p-4">
                <Plate weight={item.weight} count={item.count} unit={item.unit} />
                <div className="min-w-0 flex-1 sm:flex sm:items-center sm:gap-4">
                  <div className="min-w-0 flex-1">
                    <p className="text-[17px] font-bold">
                      {item.subject.type === "member" ? (
                        <Link href={`/desk/members/${item.subject.id}`} className="hover:underline">
                          {item.name}
                        </Link>
                      ) : (
                        item.name
                      )}
                      <span className="ml-2 text-sm font-medium text-steel">{item.who.name}</span>
                    </p>
                    <p className="mt-0.5 text-[15px] leading-snug">{item.reason}</p>
                    {item.also.map((a) => (
                      <p key={a} className="mt-0.5 text-sm text-steel">
                        Also: {a}
                      </p>
                    ))}
                  </div>
                  <button type="button" className={`${button.plain} mt-3 w-28 sm:mt-0`} onClick={() => setOpen(item)}>
                    {item.channel === "call" ? "Call" : "Message"}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      <aside className="space-y-8 lg:pt-20">
        {waiting.length > 0 ? (
          <section>
            <h2 className="text-sm font-bold">Waiting for a reply</h2>
            <ul className="mt-1 divide-y divide-line">
              {waiting.map((m) => (
                <li key={m.id} className="flex items-center justify-between gap-3 py-2">
                  <span>{m.name}</span>
                  <button type="button" className={button.quiet} onClick={() => setAnswering(m)}>
                    They replied
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <section>
          <h2 className="text-sm font-bold">Came back after a follow-up</h2>
          <p className="display mt-2 text-3xl">
            {back.returned} of {back.contacted}
          </p>
          <p className="mt-1 text-sm text-steel">
            Members contacted in the last 30 days who trained again within a week.
          </p>
        </section>

        <section>
          <h2 className="text-sm font-bold">Trained today</h2>
          <p className="display mt-2 text-3xl">{state.checkins.length}</p>
          <Link href="/desk/checkin" className={`${button.quiet} -ml-4`}>
            See who
          </Link>
        </section>

        {rewards.length > 0 ? (
          <section>
            <h2 className="text-sm font-bold">Rewards to hand over</h2>
            <ul className="mt-2 space-y-3">
              {rewards.map(({ member, reward }) => (
                <li key={`${member.id}-${reward.weeks}`} className="rounded-xl border border-line bg-sheet p-3.5">
                  <p className="font-bold">{member.name}</p>
                  <p className="text-sm text-steel">
                    {reward.weeks} weeks on routine. {reward.name}.
                  </p>
                  <button
                    type="button"
                    className={`${button.plain} mt-2.5 w-full`}
                    onClick={() => {
                      update((s) => giveReward(s, member.id, reward.weeks));
                      toast(`Reward given to ${firstName(member.name)}`);
                    }}
                  >
                    Mark as given
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </aside>

      {open ? <ContactSheet key={open.key} item={open} onClose={() => setOpen(null)} /> : null}
      {answering ? (
        <Sheet title={`What did ${firstName(answering.name)} say?`} onClose={() => setAnswering(null)}>
          <ReplyButtons
            name={answering.name}
            onReply={(reply, days) => {
              update((s) => recordReply(s, answering.id, reply, days));
              toast(replyToast(answering.name, reply, days));
              setAnswering(null);
            }}
          />
        </Sheet>
      ) : null}
    </div>
  );
}
