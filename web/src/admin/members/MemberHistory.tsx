import Link from "next/link";
import { CHANNEL_OPTIONS, CONTACT_KIND_OPTIONS, METHOD_OPTIONS, REPLY_OPTIONS } from "../../collections/fields.ts";
import { idOf } from "../../access/gym.ts";
import { indiaDay } from "../../lib/india.ts";
import type { Payment } from "../../payload-types.ts";
import { receiptLink } from "../payments/receiptLink.ts";
import { endedEarly, longDay, neverRan, rupees, termDates } from "../ui/format.ts";
import { listLink } from "../ui/links.ts";
import type { MemberPage, Term } from "./loadMember.ts";

function labelOf(options: { label: string; value: string }[], value: string | null | undefined): string | undefined {
  return options.find((option) => option.value === value)?.label;
}

/** The latest follow-ups. "Opened in WhatsApp" is all we know: whether it was sent is not recorded. */
export function FollowUpLog({ page: { followUps, gym, member } }: { page: MemberPage }) {
  return (
    <section className="gym-card gym-stack">
      <h2 className="gym-heading">Recent follow-ups</h2>
      {followUps.length === 0 ? (
        <p className="gym-note">None so far. Member since {longDay(member.startedOn)}.</p>
      ) : (
        <>
          <ul className="gym-log">
            {followUps.map((contact) => (
              <li key={contact.id}>
                <span>
                  {labelOf(CONTACT_KIND_OPTIONS, contact.kind)}{" "}
                  {contact.reply ? <span className="gym-badge">{labelOf(REPLY_OPTIONS, contact.reply)}</span> : null}
                </span>
                <span className="gym-note">
                  {labelOf(CHANNEL_OPTIONS, contact.channel)}, {longDay(contact.day)}
                  {contact.by ? `, ${gym.names.trainer(idOf(contact.by)).name}` : ""}
                </span>
              </li>
            ))}
          </ul>
          <Link className="gym-btn gym-btn--quiet gym-btn--small" href={listLink("contacts", [["member", "equals", member.id]])}>
            All follow-ups
          </Link>
        </>
      )}
    </section>
  );
}

/** Each plan bought and every payment, newest first. */
export function PlanAndPayments({ page: { terms, payments } }: { page: MemberPage }) {
  const refunded = new Set(payments.flatMap((payment) => (payment.refundOf ? [idOf(payment.refundOf)] : [])));
  return (
    <div className="gym-member__columns">
      <section className="gym-card gym-card--flush">
        <h2 className="gym-heading gym-member__tablehead">Plans</h2>
        {terms.length === 0 ? <p className="gym-empty">No plan bought yet.</p> : <Terms terms={terms.toReversed()} />}
      </section>
      <section className="gym-card gym-card--flush">
        <h2 className="gym-heading gym-member__tablehead">Payments</h2>
        {payments.length === 0 ? (
          <p className="gym-empty">No payments yet.</p>
        ) : (
          <Payments payments={payments} terms={terms} refunded={refunded} />
        )}
      </section>
    </div>
  );
}

function Terms({ terms }: { terms: Term[] }) {
  return (
    <div className="gym-table-wrap">
      <table className="gym-table">
        <thead>
          <tr>
            <th scope="col">Plan</th>
            <th scope="col" className="is-number">
              To pay
            </th>
            <th scope="col" className="is-number">
              Paid
            </th>
            <th scope="col" className="is-number">
              Due
            </th>
          </tr>
        </thead>
        <tbody>
          {terms.map((term) => (
            <tr key={term.id}>
              <td>
                {term.plan}
                <span className="gym-note gym-member__sub">
                  {neverRan(term) ? `Refunded before it started on ${longDay(term.startsOn)}.` : termDates(term)}
                  {term.cancelledOn && !neverRan(term) ? (endedEarly(term) ? ". Refunded and ended early." : ". Refunded.") : null}
                </span>
              </td>
              <td className="is-number">{rupees(term.toPay)}</td>
              <td className="is-number">{rupees(term.paid)}</td>
              <td className="is-number">{term.due > 0 ? <strong>{rupees(term.due)}</strong> : "–"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Payments({ payments, terms, refunded }: { payments: Payment[]; terms: Term[]; refunded: Set<string> }) {
  function what(payment: Payment): string {
    if (payment.note) return payment.note;
    const term = payment.membership ? terms.find(({ id }) => id === idOf(payment.membership as string)) : undefined;
    return term?.plan ?? "Other sale";
  }

  return (
    <div className="gym-table-wrap">
      <table className="gym-table">
        <thead>
          <tr>
            <th scope="col">For</th>
            <th scope="col" className="is-number">
              Amount
            </th>
            <th scope="col">Receipt</th>
          </tr>
        </thead>
        <tbody>
          {payments.map((payment) => (
            <tr key={payment.id}>
              <td>
                {what(payment)}
                <span className="gym-note gym-member__sub">
                  {longDay(indiaDay(new Date(payment.paidAt)))}, {labelOf(METHOD_OPTIONS, payment.method)}
                  {refunded.has(payment.id) ? ". Refunded." : null}
                </span>
              </td>
              <td className="is-number">{payment.amount < 0 ? `−${rupees(-payment.amount)}` : rupees(payment.amount)}</td>
              <td>
                <Link href={receiptLink(payment.id)}>{payment.receiptNumber}</Link>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
