"use client";

import { Pill } from "@payloadcms/ui";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition, type FormEvent, type KeyboardEvent } from "react";
import type { Day } from "../../lib/types.ts";
import type { CheckInResult } from "../../server/actions.ts";
import { postAction } from "../ui/api.ts";
import { BUTTON, MAIN_BUTTON } from "../ui/button.ts";
import { formatPhone, rupees } from "../ui/format.ts";
import { findMembers, onlyMatch, type Found, type Matches } from "./findMembers.ts";
import { planStatus } from "./planStatus.ts";
import { Result } from "./Result.tsx";

const TYPING_PAUSE = 150;

interface Props {
  today: Day;
  /** Plan names by id. */
  plans: Record<string, string>;
  /** Members on pause today, with the last day of the pause. */
  paused: Record<string, Day>;
  /** Members already checked in today, with the time. */
  here: Record<string, string>;
  /** The owner, a manager or the front desk, who can renew a plan and take a payment. */
  desk: boolean;
}

/** Find a member, check them in, and see at once whether something needs saying at the counter. */
export function Desk({ today, plans, paused, here, desk }: Props) {
  const router = useRouter();
  const [refreshing, startRefresh] = useTransition();
  const box = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [text, setText] = useState("");
  const [matches, setMatches] = useState<Matches | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);
  /** The text that Enter was pressed on while it matched several members. */
  const [unclear, setUnclear] = useState<string | null>(null);
  /** Who is being checked in at this moment: a name, or what was typed. */
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const turn = useRef(Promise.resolve());
  const [last, setLast] = useState<{ member: Found; result: CheckInResult } | null>(null);
  const wanted = text.trim();
  const shown = wanted ? matches : null;

  useEffect(() => {
    if (!wanted) return;
    const stop = new AbortController();
    const timer = setTimeout(() => {
      findMembers(wanted, stop.signal)
        .then((found) => {
          setMatches(found);
          setSearchError(null);
        })
        .catch((reason: Error) => {
          if (!stop.signal.aborted) setSearchError(reason.message);
        });
    }, TYPING_PAUSE);
    return () => {
      clearTimeout(timer);
      stop.abort();
    };
  }, [wanted]);

  /** Each check-in waits for the one before it, so that the results show in the order they were asked for. */
  function inTurn(who: string, work: () => Promise<void>) {
    setError(null);
    turn.current = turn.current.then(async () => {
      setBusy(who);
      try {
        await work();
      } catch (reason) {
        // Added to what is there: the next one in line must not hide who was missed.
        const problem = `${who} could not be checked in. ${(reason as Error).message}`;
        setError((before) => (before ? `${before} ${problem}` : problem));
      }
      setBusy(null);
    });
  }

  async function checkIn(member: Found) {
    const result = await postAction<CheckInResult>("check-in", { memberId: member.id });
    setLast({ member, result });
    startRefresh(() => router.refresh());
  }

  function empty() {
    setText("");
    setMatches(null);
  }

  function onPress(member: Found) {
    // Selected, so that typing the next name replaces this one.
    box.current?.select();
    inTurn(member.name, async () => {
      try {
        await checkIn(member);
        if (box.current?.value === text) empty();
      } finally {
        box.current?.focus();
      }
    });
  }

  function onEnter(event: FormEvent) {
    event.preventDefault();
    // Enter can come before the list has caught up with the typing. Then the search is done here.
    const ready = matches?.text === wanted ? matches : null;
    if (!wanted) return;
    if (ready && !onlyMatch(ready)) return setUnclear(wanted);
    // The box is free for the next name at once, and a second Enter finds it empty.
    empty();
    inTurn(wanted, async () => {
      const putBack = () => setText((now) => now || wanted);
      try {
        const found = ready ?? (await findMembers(wanted));
        const member = onlyMatch(found);
        if (member) return await checkIn(member);
        if (box.current?.value) throw new Error(`${howMany(found)}.`);
        setMatches(found);
        setUnclear(wanted);
        putBack();
      } catch (reason) {
        putBack();
        throw reason;
      }
    });
  }

  /** Up and down move between the box and the rows. Enter then presses the button of that row. */
  function onArrow(event: KeyboardEvent) {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const stops = [box.current, ...(list.current?.querySelectorAll("button") ?? [])];
    const next = stops[stops.indexOf(document.activeElement as HTMLButtonElement) + (event.key === "ArrowDown" ? 1 : -1)];
    event.preventDefault();
    next?.focus();
  }

  return (
    <section className="ci-desk" aria-label="Check in a member" onKeyDown={onArrow}>
      <form role="search" onSubmit={onEnter}>
        <label className="gym-field">
          <span className="gym-label">Name or phone number</span>
          <input
            ref={box}
            className="gym-input"
            type="search"
            autoComplete="off"
            autoFocus
            enterKeyHint="go"
            placeholder="Start typing"
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
        </label>
      </form>

      {error || searchError ? (
        <p role="alert" className="gym-error">
          {error ?? searchError}
        </p>
      ) : null}

      <p role="status" className={shown && shown.text === unclear ? "ci-unclear" : "gym-note"}>
        {shown ? hint(shown, shown.text === unclear) : busy ? `Checking in ${busy}` : null}
      </p>

      {shown && shown.members.length > 0 ? (
        <ul ref={list} className="ci-matches" aria-busy={busy !== null}>
          {shown.members.map((member) => {
            const status = planStatus(member, today, paused[member.id]);
            return (
              <li key={member.id}>
                <div className="ci-match__who">
                  <strong>{member.name}</strong>
                  <span className="gym-muted">{formatPhone(member.phone)}</span>
                </div>
                <div className="ci-match__plan">
                  {member.plan ? <span>{plans[member.plan]}</span> : null}
                  <Pill pillStyle={status.tone} size="small">
                    {status.label}
                  </Pill>
                  {member.dueAmount ? (
                    <Pill pillStyle="warning" size="small">
                      {rupees(member.dueAmount)} due
                    </Pill>
                  ) : null}
                  {here[member.id] ? <Pill size="small">Here since {here[member.id]}</Pill> : null}
                </div>
                <button
                  type="button"
                  className={onlyMatch(shown) ? MAIN_BUTTON : BUTTON}
                  disabled={busy !== null || refreshing}
                  onClick={() => onPress(member)}
                  aria-label={`Check in ${member.name}`}
                >
                  Check in
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}

      {/* Stays while the next name is typed: it can say that the plan has ended or that money is due. */}
      <div role="status">{last ? <Result {...last} today={today} at={here[last.member.id]} desk={desk} /> : null}</div>
    </section>
  );
}

function howMany({ total, more }: Matches): string {
  if (total === 0) return more ? "Too many names to look through" : "No member matches";
  return `${total}${more ? " or more" : ""} ${total === 1 && !more ? "member matches" : "members match"}`;
}

/** What to do next. After Enter on several matches it also says that nobody was checked in. */
function hint(found: Matches, unclear: boolean): string {
  if (onlyMatch(found)) return "One match. Press Enter to check in.";
  if (found.total === 0) {
    return found.more ? `${howMany(found)}. Type more letters.` : `${howMany(found)}. Try fewer letters, or the last digits of the phone number.`;
  }
  const first = found.total > found.members.length ? ` The first ${found.members.length} are shown.` : "";
  return `${unclear ? "Nobody is checked in yet. " : ""}${howMany(found)}.${first} Pick one with the arrow keys and Enter, or type more.`;
}
