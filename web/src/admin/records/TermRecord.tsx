import { Link } from "@payloadcms/ui";
import type { DocumentViewServerProps } from "payload";
import type { Member, Plan, User } from "../../payload-types.ts";
import { BUTTON } from "../ui/button.ts";
import { dayTime, endedEarly, longDay, neverRan, rupees, termDates } from "../ui/format.ts";
import { RecordPage } from "./RecordPage.tsx";
import { Row } from "./Row.tsx";
import "./records.css";

/** One plan that was sold: for whom, for how long, and what was paid on it. */
export async function TermRecord({ doc, initPageResult }: DocumentViewServerProps) {
  const { payload, user } = initPageResult.req;
  if (!user) return null;
  const asUser = { overrideAccess: false, user } as const;
  const [term, payments] = await Promise.all([
    payload.findByID({ ...asUser, collection: "memberships", id: doc.id, depth: 1 }),
    payload.find({ ...asUser, collection: "payments", where: { membership: { equals: doc.id } }, sort: "paidAt", depth: 0, pagination: false }),
  ]);
  const member = term.member as Member;
  const plan = (term.plan as Plan).name;
  const soldBy = term.soldBy as User | null | undefined;
  const toPay = term.price - term.discount;
  const paid = payments.docs.reduce((sum, { amount }) => sum + amount, 0);
  const due = term.cancelledOn ? 0 : Math.max(0, toPay - paid);

  return (
    <RecordPage
      list={{ label: "Plans sold", href: "/admin/collections/memberships" }}
      title={`${plan} for ${member.name}`}
      actions={
        <Link className={BUTTON} href={`/admin/collections/members/${member.id}`}>
          Open member
        </Link>
      }
    >
      <article className="gym-sheet">
        <dl>
          <Row label="Sold as">{term.kind === "renewal" ? "A renewal" : "A first plan"}</Row>
          <Row label="Runs">{neverRan(term) ? `Never: ${termDates(term)}` : termDates(term)}</Row>
          {term.cancelledOn && !neverRan(term) ? (
            <Row label={endedEarly(term) ? "Ended early" : "Refunded"}>
              {longDay(term.cancelledOn)}, {endedEarly(term) ? "after a refund" : "after its last day"}
            </Row>
          ) : null}
          <Row label="Price">{rupees(term.price)}</Row>
          {term.discount > 0 ? <Row label="Discount">{rupees(term.discount)}</Row> : null}
          <Row label="Paid">{rupees(paid)}</Row>
          <Row label="Still due">{due > 0 ? rupees(due) : "Nothing"}</Row>
          <Row label="Sold on">
            {longDay(term.soldOn)}
            {soldBy ? `, by ${soldBy.name}` : ""}
          </Row>
          {payments.docs.length > 0 ? (
            <Row label={payments.docs.length === 1 ? "Payment" : "Payments"}>
              <ul>
                {payments.docs.map((payment) => (
                  <li key={payment.id}>
                    <Link href={`/admin/collections/payments/${payment.id}`}>{payment.receiptNumber}</Link>{" "}
                    {payment.amount < 0 ? `Refund of ${rupees(-payment.amount)}` : rupees(payment.amount)}
                    <span className="gym-note">{dayTime(payment.paidAt)}</span>
                  </li>
                ))}
              </ul>
            </Row>
          ) : null}
        </dl>
      </article>
    </RecordPage>
  );
}
