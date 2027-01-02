import { addDays, diffDays } from "../lib/dates.ts";
import type { Day } from "../lib/types.ts";
import { dayOf } from "./clock.ts";
import { daysToJoin, followLead } from "./leads.ts";
import { type Random, random } from "./random.ts";
import type { LeadRecord, MemberRecord, Source } from "./records.ts";
import { newcomerDays } from "./season.ts";
import { MEMBER_STORIES } from "./storylines.ts";

// Where more of the members came from, so the revenue by lead source says something. Written last,
// from finished lives: a lead tells how somebody found the gym and changes nothing about the member.
// All of these leads are closed for more than a month. Today's list, the lead board and the leads of
// the last 30 days stay as they are.

/** Members who get the lead they came from, and further leads that were lost, so conversion over all sources stays as it was. */
const MORE: Record<Source, { joined: number; lost: number }> = {
  "walk-in": { joined: 26, lost: 28 },
  referral: { joined: 24, lost: 26 },
  instagram: { joined: 13, lost: 48 },
  google: { joined: 4, lost: 6 },
  website: { joined: 2, lost: 2 },
  phone: { joined: 1, lost: 2 },
};

/** How many of them belong to the five weeks after the gym opened. The rest are spread over the time since. */
const OPENING = { days: 35, joined: 33, lost: 45 };

/** Earlier members who just walked in, as far as anybody knew, and turn out to have been sent by a friend. */
const SENT_BY_A_FRIEND = 10;

/** The lead board shows closed leads for 30 days (CLOSED_DAYS in src/admin/leadboard/board.ts). */
const BOARD_DAYS = 30;

/**
 * The periods the dashboard is mostly read for, and the part of their revenue that may come from
 * members nobody asked how they heard of the gym. A single yearly plan weighs more in a short one.
 */
const PERIODS = [
  { days: 30, notRecorded: { min: 0.1, max: 0.3 } },
  { days: 90, notRecorded: { min: 0.1, max: 0.3 } },
  { days: 365, notRecorded: { min: 0.15, max: 0.25 } },
];
const MOST_WALK_INS = 0.35;

/** Three draws are usual. In some months the money already fell in a way that no draw can fit, and then the nearest will do. */
const MOST_DRAWS = 300;

const listOf = (key: "joined" | "lost", sources = Object.keys(MORE) as Source[]) =>
  sources.flatMap((source) => Array.from({ length: MORE[source][key] }, () => source));
const JOINED = listOf("joined").length;
const LOST = listOf("lost").length;

/** A member, and the enquiry they turn out to have made. */
interface Origin {
  member: MemberRecord;
  source: Source;
  enquiredOn: Day;
}

/** All leads: the ones there were, with what came to light about some of them, and the further ones. */
export function withOrigins(
  members: MemberRecord[], leads: LeadRecord[], opened: Day, today: Day, person: () => { name: string; phone: string },
): LeadRecord[] {
  const rng = random("origins");
  const lost = lostLeads(opened, today, person, rng);
  const { origins, friends } = drawOrigins(members, leads, lost, opened, today, rng);
  const joined = origins.map(({ member, source, enquiredOn }) => {
    const enquiry = { name: member.name, phone: member.phone, source, enquiredOn, closesOn: member.joinedOn, joins: true };
    return { ...followLead(enquiry, today, random(`lead ${member.name}`), member.createdAt), member };
  });
  return [...leads.map((lead) => (friends.has(lead) ? { ...lead, source: "referral" as const } : lead)), ...joined, ...lost];
}

/** The last day on which a lead can have closed without being on the board today. */
const offTheBoard = (today: Day) => addDays(today, -BOARD_DAYS - 1);

function lostLeads(opened: Day, today: Day, person: () => { name: string; phone: string }, rng: Random): LeadRecord[] {
  const last = offTheBoard(today);
  const sources = rng.shuffle(listOf("lost"));
  const days = [
    ...newcomerDays(OPENING.lost, opened, addDays(opened, OPENING.days - 1), rng),
    ...newcomerDays(LOST - OPENING.lost, addDays(opened, OPENING.days), addDays(last, -7), rng),
  ];
  return days.map((enquiredOn, i) => {
    const gaveUp = addDays(enquiredOn, rng.whole(5, 24));
    const enquiry = { ...person(), source: sources[i], enquiredOn, closesOn: gaveUp > last ? last : gaveUp, joins: false };
    return followLead(enquiry, today, random(`lead ${enquiry.name}`));
  });
}

interface Draw {
  origins: Origin[];
  friends: Set<LeadRecord>;
}

/**
 * Picks the members and their sources. One yearly plan can be a tenth of a month's revenue, so this takes
 * the first draw that reads well over every period, or the nearest one.
 */
function drawOrigins(members: MemberRecord[], leads: LeadRecord[], lost: LeadRecord[], opened: Day, today: Day, rng: Random): Draw {
  const named = new Set(MEMBER_STORIES.map((story) => story.name));
  const known = leads.flatMap((lead) => (lead.member ? [{ lead, member: lead.member }] : []));
  const haveOne = new Set(known.map(({ member }) => member));
  const last = offTheBoard(today);
  const unknown = members.filter((m) => !haveOne.has(m) && !named.has(m.name) && m.joinedOn <= last);
  const walkedIn = known.filter(({ lead, member }) => lead.source === "walk-in" && !named.has(member.name) && member.joinedOn <= last);
  const isEarly = (m: MemberRecord) => diffDays(m.joinedOn, opened) < OPENING.days;
  const early = unknown.filter(isEarly);
  const later = unknown.filter((m) => !isEarly(m));
  const periods = PERIODS.map((p) => ({ ...p, ...periodFrom(addDays(today, 1 - p.days), members, leads, lost) }));
  const year = periods[periods.length - 1];
  const byWorth = (list: MemberRecord[]) =>
    list.map((member) => ({ member, worth: year.paid.get(member)! * rng.next() })).sort((a, b) => b.worth - a.worth).map((m) => m.member);

  let nearest: Draw & { misfit: number } = { origins: [], friends: new Set(), misfit: Infinity };
  for (let draw = 1; draw <= MOST_DRAWS && nearest.misfit > 0; draw++) {
    const chosen = [...rng.shuffle(early).slice(0, OPENING.joined), ...rng.shuffle(later).slice(0, JOINED - OPENING.joined)];
    // Friends of members stay and take longer plans, people from Instagram often try a month. Often, not always.
    const sources = [
      ...listOf("joined", ["referral"]),
      ...rng.shuffle(listOf("joined", ["walk-in", "google", "website", "phone"])),
      ...listOf("joined", ["instagram"]),
    ];
    const origins = byWorth(chosen).map((member, i) => {
      const asked = addDays(member.joinedOn, -daysToJoin(sources[i], rng));
      return { member, source: sources[i], enquiredOn: asked < opened ? opened : asked };
    });
    const sent = new Set(byWorth(walkedIn.map(({ member }) => member)).slice(0, SENT_BY_A_FRIEND));
    const friends = new Set(walkedIn.filter(({ member }) => sent.has(member)).map(({ lead }) => lead));

    const sourceOf = new Map<MemberRecord, Source>([
      ...known.map(({ lead, member }) => [member, friends.has(lead) ? "referral" : lead.source] as const),
      ...origins.map((o) => [o.member, o.source] as const),
    ]);
    const perMember = (source: Source) => revenueOf(source, year, sourceOf) / [...sourceOf.values()].filter((s) => s === source).length;
    const misfit =
      periods.reduce((sum, period) => sum + oddity(period, sourceOf, origins) + (inOrder(period, sourceOf) ? 0 : period === year ? 1 : 0.005), 0) +
      (perMember("referral") >= perMember("instagram") * 1.15 ? 0 : 1);
    if (misfit < nearest.misfit) nearest = { origins, friends, misfit };
  }
  return nearest;
}

/** What the dashboard counts from this day on: what each member paid, and the leads that came in. */
interface Period {
  from: Day;
  paid: Map<MemberRecord, number>;
  total: number;
  asked: number;
  joined: number;
  /** The further leads that were lost. */
  lost: number;
}

function periodFrom(from: Day, members: MemberRecord[], leads: LeadRecord[], lost: LeadRecord[]): Period {
  const asked = leads.filter((lead) => lead.enquiredOn >= from);
  const paid = new Map(members.map((m) => [m, m.payments.reduce((sum, p) => sum + (dayOf(p.paidAt) >= from ? p.amount : 0), 0)]));
  return {
    from,
    paid,
    total: [...paid.values()].reduce((sum, n) => sum + n, 0),
    asked: asked.length,
    joined: asked.filter((lead) => lead.member).length,
    lost: lost.filter((lead) => lead.enquiredOn >= from).length,
  };
}

function revenueOf(source: Source | undefined, { paid }: Period, sourceOf: Map<MemberRecord, Source>): number {
  let sum = 0;
  for (const [member, amount] of paid) if (sourceOf.get(member) === source) sum += amount;
  return sum;
}

/** Walk-ins and referrals bring in the most, as in most Indian gyms. */
function inOrder(period: Period, sourceOf: Map<MemberRecord, Source>): boolean {
  const others = (["instagram", "google", "website", "phone"] as const).map((source) => revenueOf(source, period, sourceOf));
  return Math.min(revenueOf("walk-in", period, sourceOf), revenueOf("referral", period, sourceOf)) >= Math.max(...others);
}

/** How far this period is from a believable one: the part not recorded, the part of walk-ins, and conversion against what it was. */
function oddity(period: Period & (typeof PERIODS)[number], sourceOf: Map<MemberRecord, Source>, origins: Origin[]): number {
  const { min, max } = period.notRecorded;
  const share = revenueOf(undefined, period, sourceOf) / period.total;
  const walkIns = revenueOf("walk-in", period, sourceOf) / period.total;
  const joined = origins.filter((o) => o.enquiredOn >= period.from).length;
  const conversion = (period.joined + joined) / (period.asked + joined + period.lost);
  const drift = Math.abs(conversion - period.joined / period.asked);
  return Math.max(0, min - share, share - max) + Math.max(0, walkIns - MOST_WALK_INS) + Math.max(0, drift - 0.03);
}
