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
    <>
      {followUps.length === 0 ? (
        <p className="gym-note">None so far.</p>
      ) : (
        <ul className="gym-log">
          {followUps.map((contact) => (
            <li key={contact.id}>
              {labelOf(CONTACT_KIND_OPTIONS, contact.kind)}
              {contact.reply ? `: ${labelOf(REPLY_OPTIONS, contact.reply)}` : null}
              <span className="gym-note gym-member__sub">
                {labelOf(CHANNEL_OPTIONS, contact.channel)}, {longDay(contact.day)}
                {contact.by ? `, ${gym.names.trainer(idOf(contact.by)).name}` : ""}
              </span>
            </li>
          ))}
        </ul>
      )}
      <div className="gym-row">
        <Link className="gym-link" href={`/admin/collections/tasks/create?member=${member.id}`}>
          Add a call-back
        </Link>
        {followUps.length > 0 ? (
          <Link className="gym-link" href={listLink("contacts", [["member", "equals", member.id]])}>
            All follow-ups
          </Link>
        ) : null}
      </div>
    </>
  );
}

/** Each plan bought and every payment, newest first. */
export function PlanAndPayments({ page: { terms, payments } }: { page: MemberPage }) {
  const refunded = new Set(payments.flatMap((payment) => (payment.refundOf ? [idOf(payment.refundOf)] : [])));
  return (
    <>
      {terms.length === 0 ? <p className="gym-note">No plan bought yet.</p> : <Terms terms={terms.toReversed()} />}
      {payments.length === 0 ? (
        <p className="gym-note">No payments yet.</p>
      ) : (
        <Payments payments={payments} terms={terms} refunded={refunded} />
      )}
    </>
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
            <th scope="col">Payment</th>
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
