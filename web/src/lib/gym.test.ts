import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { gym } from "../config/gym.ts";
import * as act from "./actions.ts";
import { absenceOf, buildAttention, cameBack, plateLabel, restingMembers, waitingForReply } from "./attention.ts";
import { addDays, addMonths, diffDays } from "./dates.ts";
import { seedState } from "./seed.ts";
import { streakOf } from "./streak.ts";
import type { Day, GymState, Member, Weekday } from "./types.ts";

// 2027-01-01 is a Friday.
const FRI = "2027-01-01";
const MWF: Weekday[] = [1, 3, 5];

function member(over: Partial<Member> = {}): Member {
  return {
    id: "m1", name: "Test Member", phone: "5550000999", planId: gym.plans[0].id, trainerId: gym.trainers[0].id,
    startedOn: "2026-11-02", expiresOn: "2027-03-31", trainingDays: MWF, under18: false,
    messagesOk: true, dueAmount: 0, visits: [], pauses: [], contacts: [], rewardsGiven: [],
    lifts: {}, measurements: [], ...over,
  };
}

function gymWith(m: Member, today: Day): GymState {
  return { today, members: [m], enquiries: [], tasks: [], checkins: [] };
}

const kinds = (m: Member, today: Day) => buildAttention(gymWith(m, today)).map((i) => i.kind);

describe("dates", () => {
  it("handles month ends and year ends", () => {
    assert.equal(addMonths("2027-01-31", 1), "2027-02-28");
    assert.equal(addMonths("2026-11-30", 3), "2027-02-28");
    assert.equal(addDays("2026-12-31", 1), "2027-01-01");
    assert.equal(diffDays("2027-03-01", "2027-02-28"), 1);
  });
});

describe("follow-up rules", () => {
  it("leaves a Mon/Wed/Fri member alone over the weekend", () => {
    const m = member({ visits: [FRI] });
    for (const day of ["2027-01-02", "2027-01-03", "2027-01-04"]) {
      assert.deepEqual(kinds(m, day), [], day);
    }
    assert.equal(restingMembers(gymWith(m, "2027-01-04")).length, 1);
  });

  it("flags the day after a planned day is missed", () => {
    const m = member({ visits: [FRI] });
    const [item] = buildAttention(gymWith(m, "2027-01-05"));
    assert.equal(item.kind, "missed");
    assert.equal(item.channel, "message");
    assert.match(item.reason, /^Missed Mon\./);
  });

  it("climbs the ladder at 7, 10 and 21 days", () => {
    const m = member({ visits: [FRI] });
    assert.deepEqual(kinds(m, addDays(FRI, 6)), ["missed"]);
    assert.deepEqual(kinds(m, addDays(FRI, 7)), ["week"]);
    assert.deepEqual(kinds(m, addDays(FRI, 10)), ["call"]);
    assert.deepEqual(kinds(m, addDays(FRI, 21)), ["manager"]);
  });

  it("does not flag a once-a-week member who is on time", () => {
    const m = member({ trainingDays: [5], visits: [FRI] });
    assert.deepEqual(kinds(m, addDays(FRI, 7)), []);
    assert.deepEqual(kinds(m, addDays(FRI, 8)), ["week"]);
  });

  it("never follows up under-18s, paused members or people who said no", () => {
    const today = addDays(FRI, 12);
    assert.deepEqual(kinds(member({ visits: [FRI], under18: true }), today), []);
    assert.deepEqual(kinds(member({ visits: [FRI], messagesOk: false }), today), []);
    const pauses = [{ from: addDays(FRI, 1), until: addDays(FRI, 20) }];
    assert.deepEqual(kinds(member({ visits: [FRI], pauses }), today), []);
  });

  it("counts from the end of a pause, not from the visit before it", () => {
    const pauses = [{ from: addDays(FRI, 1), until: addDays(FRI, 14) }];
    const m = member({ visits: [FRI], pauses });
    assert.equal(absenceOf(m, addDays(FRI, 16)).daysAway, 2);
    assert.deepEqual(kinds(m, addDays(FRI, 16)), []);
  });

  it("sends at most one light message a week and switches to a call after two in a month", () => {
    const light = member({ visits: [FRI], contacts: [{ day: "2026-12-30", kind: "missed", channel: "message" }] });
    assert.deepEqual(kinds(light, "2027-01-05"), []);
    const twice = member({
      visits: [FRI],
      contacts: [
        { day: "2026-12-10", kind: "missed", channel: "message" },
        { day: "2026-12-20", kind: "week", channel: "message" },
      ],
    });
    assert.equal(buildAttention(gymWith(twice, "2027-01-05"))[0].channel, "call");
  });

  it("puts the plan ending soonest first, and people before payments", () => {
    const row = (id: string, over: Partial<Member>) => member({ id, name: id, visits: [FRI], ...over });
    const state: GymState = {
      ...gymWith(member(), "2027-01-05"),
      members: [
        row("owes", { dueAmount: 500, visits: ["2027-01-04"] }),
        row("week", { expiresOn: "2027-01-12", visits: ["2027-01-04"] }),
        row("tomorrow", { expiresOn: "2027-01-06", visits: ["2027-01-04"] }),
        row("slipping", {}),
      ],
    };
    assert.deepEqual(buildAttention(state).map((i) => i.name), ["slipping", "tomorrow", "week", "owes"]);
  });

  it("says on the plate what its number counts", () => {
    const plate = (over: Partial<Member>, today: Day = FRI) => {
      const [item] = buildAttention(gymWith(member({ visits: [FRI], ...over }), today));
      return [plateLabel(item.count, item.unit), item.reason];
    };
    assert.equal(plate({}, addDays(FRI, 4))[0], "4 days away");
    assert.equal(plate({ expiresOn: addDays(FRI, 7) })[0], "7 days left");
    assert.equal(plate({ expiresOn: FRI })[0], "Today");
    assert.equal(plate({ expiresOn: addDays(FRI, -1) })[0], "1 day over");
    assert.deepEqual(plate({ dueAmount: 6500, dueSince: addDays(FRI, -324) }), ["Money due", "₹6,500 still to pay after 324 days."]);
    assert.deepEqual(plate({ dueAmount: 500, dueSince: FRI }), ["Money due", "₹500 still to pay."]);
  });

  it("gives each expiry notice once", () => {
    const m = member({ visits: [FRI], expiresOn: addDays(FRI, 7) });
    assert.deepEqual(kinds(m, FRI), ["expiry"]);
    const sent = act.logContact(gymWith(m, FRI), "m1", { kind: "expiry", channel: "message", step: "7" });
    assert.deepEqual(buildAttention(sent), []);
    // Four days later the next notice is due. It shares a row with the missed Monday.
    const [row] = buildAttention({ ...sent, today: addDays(FRI, 4) });
    assert.equal(row.kind, "missed");
    assert.match(row.also[0], /^Plan ends in 3 days/);
  });
});

describe("streak", () => {
  const monday = "2026-11-02";
  const weeksOf = (n: number, missing: number[] = []) =>
    Array.from({ length: n }, (_, w) => w)
      .filter((w) => !missing.includes(w))
      .flatMap((w) => [0, 2, 4].map((d) => addDays(monday, 7 * w + d)));

  it("counts weeks where planned days were met", () => {
    const s = streakOf(member({ visits: weeksOf(8) }), addDays(monday, 56));
    assert.equal(s.weeks, 8);
    assert.deepEqual(s.due.map((r) => r.weeks), [4, 8]);
    assert.equal(s.next?.weeks, 12);
  });

  it("forgives one missed week in four, but not two", () => {
    const today = addDays(monday, 56);
    assert.equal(streakOf(member({ visits: weeksOf(8, [4]) }), today).weeks, 7);
    assert.equal(streakOf(member({ visits: weeksOf(8, [4, 6]) }), today).weeks, 1);
  });

  it("ignores fully paused weeks", () => {
    const pauses = [{ from: addDays(monday, 28), until: addDays(monday, 34) }];
    const s = streakOf(member({ visits: weeksOf(8, [4]), pauses }), addDays(monday, 56));
    assert.equal(s.weeks, 7);
    assert.equal(s.restWeekLeft, true);
  });
});

describe("actions", () => {
  it("takes an enquiry through to a checked-in member", () => {
    let s = seedState(FRI);
    s = act.addEnquiry(s, { name: "New Person", phone: "5550000300", goal: "Get stronger", source: "Website" });
    const enquiryId = s.enquiries[0].id;
    assert.ok(buildAttention(s).some((i) => i.subject.id === enquiryId));
    assert.equal(new Set(s.enquiries.map((e) => e.id)).size, s.enquiries.length);

    const joined = act.joinMember(s, {
      enquiryId, name: "New Person", phone: "5550000300", planId: gym.plans[0].id, trainerId: gym.trainers[0].id,
      trainingDays: MWF, under18: false, messagesOk: true, paid: gym.plans[0].price - 500,
    });
    s = joined.state;
    assert.equal(new Set(s.members.map((m) => m.id)).size, s.members.length);
    assert.equal(s.members[0].dueAmount, 500);
    assert.ok(!buildAttention(s).some((i) => i.subject.id === enquiryId));

    s = act.checkIn(s, joined.id, "18:05");
    s = act.checkIn(s, joined.id, "18:06");
    assert.deepEqual(s.members[0].visits, [FRI]);
    assert.equal(s.checkins.filter((c) => c.memberId === joined.id).length, 1);
  });

  it("clears an absent member from the list when they check in", () => {
    const s = seedState(FRI);
    const away = buildAttention(s).find((i) => i.kind === "week");
    assert.ok(away);
    const after = act.checkIn(s, away.subject.id, "18:00");
    assert.ok(!buildAttention(after).some((i) => i.subject.id === away.subject.id));
  });

  it("gives paused days back, and takes back the unused ones on return", () => {
    const m = member({ visits: [FRI], expiresOn: "2027-02-01" });
    const paused = act.pauseMember(gymWith(m, FRI), "m1", 14);
    assert.equal(paused.members[0].expiresOn, "2027-02-15");
    const later = { ...paused, today: addDays(FRI, 5) };
    const back = act.resumeMember(later, "m1").members[0];
    assert.equal(back.expiresOn, "2027-02-06");
    assert.deepEqual(back.pauses, [{ from: FRI, until: addDays(FRI, 4) }]);
    assert.equal(act.resumeMember(paused, "m1").members[0].expiresOn, "2027-02-01");
  });

  it("turns each reply into the right next step", () => {
    const base = gymWith(member({ visits: [addDays(FRI, -8)] }), FRI);
    const sent = act.logContact(base, "m1", { kind: "week", channel: "message" });
    assert.equal(act.recordReply(sent, "m1", "pause").members[0].pauses.length, 1);
    assert.equal(act.recordReply(sent, "m1", "coming").members[0].snoozedUntil, addDays(FRI, 3));
    const call = act.recordReply(sent, "m1", "call-me");
    assert.equal(buildAttention(call)[0].kind, "task");
  });

  it("brings a member back tomorrow when nobody picked up", () => {
    const base = gymWith(member({ visits: [addDays(FRI, -12)] }), FRI);
    assert.deepEqual(kinds(base.members[0], FRI), ["call"]);
    const called = act.logContact(base, "m1", { kind: "call", channel: "call" });
    assert.deepEqual(buildAttention(called), [], "a call that was answered settles this step");
    const unanswered = act.tryAgainTomorrow(act.recordReply(called, "m1", "no-answer"), "m1");
    assert.deepEqual(buildAttention(unanswered), [], "off the list for today");
    assert.deepEqual(buildAttention({ ...unanswered, today: addDays(FRI, 1) }).map((i) => i.kind), ["call"]);
  });

  it("brings a missed-day call back tomorrow when nobody picked up", () => {
    const base = gymWith(member({ visits: [addDays(FRI, -4)] }), FRI);
    assert.deepEqual(kinds(base.members[0], FRI), ["missed"]);
    const called = act.logContact(base, "m1", { kind: "missed", channel: "call" });
    const unanswered = act.tryAgainTomorrow(act.recordReply(called, "m1", "no-answer"), "m1");
    assert.deepEqual(buildAttention(unanswered), []);
    assert.deepEqual(buildAttention({ ...unanswered, today: addDays(FRI, 1) }).map((i) => i.kind), ["missed"]);
    assert.deepEqual(buildAttention({ ...called, today: addDays(FRI, 1) }), [], "an answered call settles the week");
  });

  it("waits after a message nobody answered, and then goes on to the next step", () => {
    const base = gymWith(member({ visits: [FRI] }), addDays(FRI, 4));
    assert.deepEqual(buildAttention(base).map((i) => [i.kind, i.channel]), [["missed", "message"]]);
    const sent = act.logContact(base, "m1", { kind: "missed", channel: "message" });
    const unanswered = act.tryAgainTomorrow(act.recordReply(sent, "m1", "no-answer"), "m1");
    for (const away of [4, 5, 6]) {
      const state = { ...unanswered, today: addDays(FRI, away) };
      assert.deepEqual(buildAttention(state), [], `${away} days away`);
      assert.equal(waitingForReply(state).length, 1, `${away} days away`);
    }
    // A week away is a new step, so it does not wait for the week between two light messages.
    const week = act.logContact({ ...unanswered, today: addDays(FRI, 7) }, "m1", { kind: "week", channel: "message" });
    assert.deepEqual(buildAttention({ ...unanswered, today: addDays(FRI, 7) }).map((i) => [i.kind, i.channel]), [["week", "message"]]);
    const still = act.tryAgainTomorrow(act.recordReply(week, "m1", "no-answer"), "m1");
    for (const away of [8, 9]) assert.deepEqual(buildAttention({ ...still, today: addDays(FRI, away) }), [], `${away} days away`);
    assert.deepEqual(buildAttention({ ...still, today: addDays(FRI, 10) }).map((i) => i.kind), ["call"]);
  });

  it("counts a message nobody answered towards both limits", () => {
    const message = (day: Day) => ({ day, kind: "missed" as const, channel: "message" as const, reply: "no-answer" as const });
    const today = "2027-01-05";
    assert.deepEqual(kinds(member({ visits: [FRI], contacts: [message("2026-12-30")] }), today), [], "one a week");
    const twice = member({ visits: [FRI], contacts: [message("2026-12-10"), message("2026-12-20")] });
    assert.equal(buildAttention(gymWith(twice, today))[0].channel, "call", "two in 30 days");
    // A call nobody answered is no message: it holds nothing back.
    const called = member({ visits: [FRI], contacts: [{ ...message("2027-01-04"), channel: "call" }] });
    assert.deepEqual(kinds(called, today), ["missed"]);
  });

  it("does not repeat a plan-ending or money-due message because nobody answered it", () => {
    const unanswered = { channel: "message" as const, reply: "no-answer" as const, day: FRI };
    const ending = member({ visits: [FRI], expiresOn: addDays(FRI, 2), contacts: [{ ...unanswered, kind: "expiry", step: "3" }] });
    assert.deepEqual(kinds(ending, addDays(FRI, 1)), []);
    assert.deepEqual(kinds(ending, addDays(FRI, 2)), ["expiry"], "its last day is the next step");
    const owing = member({ visits: [FRI], dueAmount: 500, contacts: [{ ...unanswered, kind: "dues" }] });
    assert.deepEqual(kinds(owing, addDays(FRI, 1)), []);
  });

  it("puts an unanswered call-back off until tomorrow", () => {
    const asked = act.recordReply(
      act.logContact(gymWith(member({ visits: [FRI] }), FRI), "m1", { kind: "week", channel: "message" }),
      "m1",
      "call-me",
    );
    assert.deepEqual(buildAttention(asked).map((i) => i.kind), ["task"]);
    const tried = act.recordReply(act.logContact(asked, "m1", { kind: "task", channel: "call" }), "m1", "no-answer");
    assert.deepEqual(buildAttention(tried), []);
    assert.deepEqual(buildAttention({ ...tried, today: addDays(FRI, 1) }).map((i) => i.kind), ["task"]);
  });

  it("words a lead's follow-up by the day of the free trial", () => {
    const lead = { id: "e1", name: "Asha K", phone: "5550000203", goal: "General fitness", source: "Walk-in" as const, createdOn: addDays(FRI, -4), followUpOn: FRI, status: "open" as const };
    const row = (trialOn?: Day) => buildAttention({ ...gymWith(member({ visits: [FRI] }), FRI), enquiries: [{ ...lead, trialOn }] })[0];
    assert.match(row().message, /Which day suits you/);
    assert.match(row(addDays(FRI, -1)).reason, /Did they come/);
    assert.match(row(addDays(FRI, -1)).message, /How did it go/);
    assert.match(row(FRI).reason, /^Free trial today/);
    assert.match(row(addDays(FRI, 2)).message, /See you there/);
  });

  it("keeps a plan-ending or money-due reminder open after an unanswered call", () => {
    const ending = member({ visits: [FRI], expiresOn: addDays(FRI, 2), dueAmount: 500 });
    const called = act.logContact(gymWith(ending, FRI), "m1", { kind: "expiry", channel: "call", step: "3" });
    assert.deepEqual(buildAttention(called).map((i) => i.kind), ["dues"]);
    assert.deepEqual(buildAttention(act.recordReply(called, "m1", "no-answer")).map((i) => i.kind), ["expiry"]);
  });

  it("does not count time without a plan as time away", () => {
    const lapsed = member({ visits: ["2026-02-18"], startedOn: "2026-01-05" });
    assert.equal(absenceOf(lapsed, FRI).level, "manager");
    const rejoined = { ...lapsed, coveredFrom: addDays(FRI, -1) };
    assert.deepEqual(absenceOf(rejoined, FRI), { daysAway: 2, missed: [], level: null });
    assert.equal(absenceOf(rejoined, addDays(FRI, 4)).level, "missed");
  });

  it("counts money due from the day the unpaid plan was sold", () => {
    const owing = member({ visits: [FRI], dueAmount: 500, startedOn: "2026-01-05", dueSince: addDays(FRI, -4) });
    assert.equal(buildAttention(gymWith(owing, FRI))[0].count, 4);
  });

  it("spots a number that is already in use", () => {
    const s = seedState(FRI);
    assert.equal(act.whoHasPhone(s, "5550000101"), "Arjun N");
    assert.equal(act.whoHasPhone(s, "5550000203"), "Gokul R");
    assert.equal(act.whoHasPhone(s, "5550000203", "e3"), null);
  });

  it("waits for a reply only until the next step is due", () => {
    const base = gymWith(member({ visits: [addDays(FRI, -8)] }), FRI);
    const sent = act.logContact(base, "m1", { kind: "week", channel: "message" });
    assert.equal(waitingForReply(sent).length, 1);
    assert.equal(waitingForReply({ ...sent, today: addDays(FRI, 2) }).length, 0);
    assert.equal(waitingForReply(act.checkIn(sent, "m1", "18:00")).length, 0);
  });

  it("reads Indian phone numbers however they are typed", () => {
    assert.equal(act.cleanPhone("+91 55500 00101"), "5550000101");
    assert.equal(act.cleanPhone("055500-00101"), "5550000101");
    assert.equal(act.cleanPhone("55500"), null);
    // Ten digits that start with 91, and the marks a phone adds when a number is copied.
    assert.equal(act.cleanPhone("91987 65432"), "9198765432");
    assert.equal(act.cleanPhone("\u202a+91 98765\u00a000000\u202c"), "9876500000");
    // Another country's number, also one that has ten digits with its code, and a number with words.
    for (const other of ["+65 9123 4567", "+44 7700 900123", "447700900123", "98765 0000x", "98765 00000 Ravi"]) assert.equal(act.cleanPhone(other), null, other);
  });
});

describe("demo data", () => {
  it("tells the same story on every day of the week", () => {
    for (let i = 0; i < 7; i++) {
      const today = addDays(FRI, i);
      const s = seedState(today);
      const byKind = (k: string) => buildAttention(s).filter((x) => x.kind === k).map((x) => x.name);
      assert.deepEqual(byKind("missed"), ["Divya R"], today);
      assert.deepEqual(byKind("week"), ["Farhan S"], today);
      assert.deepEqual(byKind("call"), ["Sneha P"], today);
      assert.deepEqual(byKind("manager"), ["Karthik V"], today);
      assert.equal(byKind("expiry").length, 2, today);
      assert.ok(restingMembers(s).length >= 4, today);
      assert.deepEqual(cameBack(s), { contacted: 5, returned: 3 }, today);
      assert.ok(streakOf(s.members[0], today).weeks >= 7, today);
      assert.ok(!buildAttention(s).some((x) => x.name === "Nikhil D"), today);
    }
  });
});
