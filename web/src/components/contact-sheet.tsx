"use client";

import { useState } from "react";
import { formatPhone, logContact, recordReply, tryAgainTomorrow, enquiryMessaged } from "@/lib/actions";
import { firstName, type AttentionItem } from "@/lib/attention";
import { update } from "@/lib/store";
import type { Reply } from "@/lib/types";
import { button, Sheet } from "./ui";
import { toast } from "./toast";

const ABSENCE = ["missed", "week", "call", "manager"];

/** The member's answer decides the next step. */
export function ReplyButtons({
  name,
  onReply,
  allowCallBack = true,
}: {
  name: string;
  onReply: (reply: Reply, pauseDays?: number) => void;
  allowCallBack?: boolean;
}) {
  const [pausing, setPausing] = useState(false);

  if (pausing) {
    return (
      <div>
        <p className="mb-2 text-[15px]">How long should {firstName(name)}&apos;s plan pause? The days are added back.</p>
        <div className="grid grid-cols-3 gap-2">
          {[7, 14, 30].map((days) => (
            <button key={days} type="button" className={button.plain} onClick={() => onReply("pause", days)}>
              {days} days
            </button>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="grid gap-2">
      <button type="button" className={button.plain} onClick={() => onReply("coming")}>
        1. Coming this week
      </button>
      <button type="button" className={button.plain} onClick={() => setPausing(true)}>
        2. Pause the plan
      </button>
      {allowCallBack ? (
        <button type="button" className={button.plain} onClick={() => onReply("call-me")}>
          3. Wants a call
        </button>
      ) : null}
    </div>
  );
}

export function replyToast(name: string, reply: Reply, pauseDays?: number) {
  const first = firstName(name);
  if (reply === "pause") return `${first}'s plan is paused for ${pauseDays} days`;
  if (reply === "call-me") return `Call back added for ${first}'s trainer`;
  return `Noted. ${first} is off the list for 3 days`;
}

export function ContactSheet({ item, onClose }: { item: AttentionItem; onClose: () => void }) {
  const [text, setText] = useState(item.message);
  const [sent, setSent] = useState(false);
  const first = firstName(item.name);
  const isEnquiry = item.subject.type === "enquiry";
  const expectsReply = ABSENCE.includes(item.kind);

  function reply(answer: Reply, pauseDays?: number) {
    update((s) => recordReply(s, item.subject.id, answer, pauseDays));
    toast(replyToast(item.name, answer, pauseDays));
    onClose();
  }

  function markSent() {
    if (isEnquiry) {
      update((s) => enquiryMessaged(s, item.subject.id));
      toast(`${first} comes back on the list in 2 days`);
      onClose();
      return;
    }
    update((s) =>
      logContact(s, item.subject.id, {
        kind: item.kind === "enquiry" ? "missed" : item.kind,
        channel: "message",
        step: item.step,
      }),
    );
    if (expectsReply) setSent(true);
    else {
      toast(`Marked as sent to ${first}`);
      onClose();
    }
  }

  function callOutcome(answer: Reply, pauseDays?: number) {
    update((s) =>
      recordReply(
        logContact(
          s,
          item.subject.id,
          { kind: item.kind === "enquiry" ? "call" : item.kind, channel: "call" },
          item.taskId,
        ),
        item.subject.id,
        answer,
        pauseDays,
      ),
    );
    toast(replyToast(item.name, answer, pauseDays));
    onClose();
  }

  if (item.channel === "call") {
    return (
      <Sheet title={`Call ${first}`} onClose={onClose}>
        <p className="text-[15px] text-steel">{item.reason}</p>
        <p className="my-4 text-2xl font-bold tracking-tight">{formatPhone(item.phone)}</p>
        <p className="mb-4 text-[15px]">
          Ask how they are first. Then offer a fresh assessment with {item.who.id === "desk" || item.who.id === "owner" ? "their trainer" : item.who.name}, or a pause.
        </p>
        <p className="mb-2 text-sm font-semibold">What did {first} say?</p>
        <ReplyButtons name={item.name} onReply={callOutcome} allowCallBack={false} />
        <button
          type="button"
          className={`${button.quiet} mt-2 w-full`}
          onClick={() => {
            if (!item.taskId) update((s) => tryAgainTomorrow(s, item.subject.id));
            toast(item.taskId ? `${first} stays on the list` : `${first} comes back on the list tomorrow`, !item.taskId);
            onClose();
          }}
        >
          Didn&apos;t pick up
        </button>
      </Sheet>
    );
  }

  if (sent) {
    return (
      <Sheet title={`Sent to ${first}`} onClose={onClose}>
        <p className="mb-4 text-[15px] text-steel">
          When {first} replies, tap what they said. You can close this and do it later from Today.
        </p>
        <ReplyButtons name={item.name} onReply={reply} />
      </Sheet>
    );
  }

  return (
    <Sheet title={`Message ${first}`} onClose={onClose}>
      <p className="mb-3 text-[15px] text-steel">{item.reason}</p>
      <label className="mb-1.5 block text-sm font-semibold" htmlFor="message">
        WhatsApp message to {formatPhone(item.phone)}
      </label>
      <textarea
        id="message"
        rows={6}
        value={text}
        onChange={(e) => setText(e.target.value)}
        className="w-full rounded-lg border border-line bg-chalk p-3 text-[15px] leading-relaxed"
      />
      <button type="button" className={`${button.main} mt-3 w-full`} disabled={!text.trim()} onClick={markSent}>
        Mark as sent
      </button>
      <p className="mt-3 text-sm text-steel">
        Nothing is sent from this demo. In the trial, this button opens WhatsApp with the message ready.
      </p>
    </Sheet>
  );
}
