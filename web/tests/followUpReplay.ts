import { buildAttention, type Names } from "../src/lib/attention.ts";
import { addDays } from "../src/lib/dates.ts";
import type { Contact, ContactKind, Day, GymState, Member, Reply, Weekday } from "../src/lib/types.ts";
import { sql } from "./helpers.ts";

// Goes back to the moment of every stored follow-up about missed days, puts the member back
// together as they were then, and asks the rules in src/lib/attention.ts what to do. The
// follow-up has to be what the list offered at that moment: the same step, by the same channel.

const NAMES: Names = { gym: "the gym", trainer: (id) => ({ id, name: "Trainer" }) };
const ABSENCE = ["missed", "week", "call", "manager"];

interface Row {
  id: string; name: string; under18: boolean; messages_ok: boolean; joined_on: Day; days: number[];
  visits: { day: Day; at: number }[];
  terms: { starts: Day; ends: Day; at: number }[];
  pauses: { from: Day; until: Day; at: number }[];
  tasks: { id: string; text: string; day: Day; at: number; closed: number | null }[];
  contacts: { day: Day; kind: string; channel: Contact["channel"]; step: string | null; reply: Reply | null; at: number }[];
}

const list = (table: string, fields: string, order: string) =>
  `coalesce((select json_agg(json_build_object(${fields}) order by ${order}) from ${table} x where x.member_id = m.id), '[]')`;
const at = (column: string) => `extract(epoch from x.${column})`;

/** Every follow-up about missed days that the rules would not have offered. */
export async function againstTheRules(): Promise<{ checked: number; wrong: string[] }> {
  const members = await sql<Row>(`
    select m.id, m.name, m.under18, m.messages_ok, m.joined_on,
      (select json_agg(d.value::text::int order by d."order") from members_training_days d where d.parent_id = m.id) as days,
      ${list("attendance", `'day', x.day, 'at', ${at("checked_in_at")}`, "x.checked_in_at")} as visits,
      ${list("memberships", `'starts', x.starts_on, 'ends', x.ends_on, 'at', ${at("created_at")}`, "x.starts_on")} as terms,
      ${list("pauses", `'from', x."from", 'until', x.until, 'at', ${at("created_at")}`, 'x."from"')} as pauses,
      ${list("tasks", `'id', x.id, 'text', x.text, 'day', x.created_on, 'at', ${at("created_at")}, 'closed', case when x.done then ${at("updated_at")} end`, "x.created_at")} as tasks,
      ${list("contacts", `'day', x.day, 'kind', x.kind, 'channel', x.channel, 'step', x.step, 'reply', x.reply, 'at', ${at("created_at")}`, "x.created_at")} as contacts
    from members m`);

  let checked = 0;
  const wrong: string[] = [];
  for (const row of members) {
    for (const contact of row.contacts) {
      if (!ABSENCE.includes(contact.kind)) continue;
      checked += 1;
      const offered = buildAttention(asItWas(row, contact.at, contact.day), NAMES)[0];
      if (offered?.kind !== contact.kind || offered.channel !== contact.channel) {
        const instead = offered ? `${offered.kind} by ${offered.channel}` : "nobody to follow up";
        wrong.push(`${row.name} ${contact.day}: ${contact.kind} by ${contact.channel}, but the list said ${instead}`);
      }
    }
  }
  return { checked, wrong };
}

function asItWas(row: Row, moment: number, today: Day): GymState {
  const before = <T extends { at: number }>(rows: T[]) => rows.filter((r) => r.at < moment);
  const visits = before(row.visits);
  const contacts = before(row.contacts);
  const terms = before(row.terms);

  let coveredFrom = terms[0].starts;
  for (const [i, term] of terms.entries()) if (i > 0 && term.starts > addDays(terms[i - 1].ends, 1)) coveredFrom = term.starts;

  // What the last answer put off, until the next visit.
  const said = contacts.findLast((c) => c.reply === "coming" || c.reply === "no-answer");
  const cameSince = said && visits.some((v) => v.at > said.at);
  const snoozedUntil = said && !cameSince ? (said.reply === "coming" ? addDays(said.day, 3) : said.day) : undefined;

  const member: Member = {
    id: row.id, name: row.name, phone: "", planId: "", trainerId: "trainer", startedOn: row.joined_on, coveredFrom, snoozedUntil,
    expiresOn: terms[terms.length - 1].ends, trainingDays: row.days as Weekday[], under18: row.under18, messagesOk: row.messages_ok,
    // Money due never comes before an absence on the list, so it is left out.
    dueAmount: 0, visits: visits.map((v) => v.day), pauses: before(row.pauses).map(({ from, until }) => ({ from, until })),
    contacts: contacts.map((c) => ({
      day: c.day, kind: c.kind as ContactKind, channel: c.channel, ...(c.step ? { step: c.step } : {}), ...(c.reply ? { reply: c.reply } : {}),
    })),
    rewardsGiven: [], lifts: {}, measurements: [],
  };
  const tasks = before(row.tasks).map((t) => ({
    id: t.id, memberId: row.id, text: t.text, trainerId: "trainer", createdOn: t.day, done: t.closed !== null && t.closed < moment,
  }));
  return { today, members: [member], enquiries: [], tasks, checkins: [] };
}
