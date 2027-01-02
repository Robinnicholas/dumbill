import { Link } from "@payloadcms/ui";
import { METHOD_OPTIONS } from "../../collections/fields.ts";
import { indiaDay } from "../../lib/india.ts";
import { Row } from "../records/Row.tsx";
import { dayTime, endedEarly, formatPhone, longDay, rupees, termDates } from "../ui/format.ts";
import type { ReceiptData } from "./loadReceipt.ts";
import "../records/records.css";
import "./receipt.css";

const recordPage = (collection: "members" | "payments", id: string) => `/admin/collections/${collection}/${id}`;

/** A payment as the member gets it on paper. In the back office (`linked`) the member and a refund can be opened from it. */
export function ReceiptSheet({ receipt, linked = false }: { receipt: ReceiptData; linked?: boolean }) {
  const { gym, payment, member, receivedBy, original, givenBack, term } = receipt;
  const refund = payment.amount < 0;
  const open = (collection: "members" | "payments", id: string, text: string) =>
    linked ? <Link href={recordPage(collection, id)}>{text}</Link> : text;

  return (
    <article className="gym-sheet gym-receipt">
      <header className="gym-receipt__head">
        <div>
          <p className="gym-receipt__gym">{gym.name}</p>
          {gym.address ? <p>{gym.address}</p> : null}
          {gym.phone ? <p>{gym.phone}</p> : null}
        </div>
        <div className="gym-receipt__number">
          <p>{refund ? "Refund receipt" : "Receipt"}</p>
          <p>
            <strong>{payment.receiptNumber}</strong>
          </p>
        </div>
      </header>

      <p className="gym-receipt__amount">
        <span>{refund ? "Given back" : "Received"}</span>
        <strong>{rupees(Math.abs(payment.amount))}</strong>
      </p>

      <dl>
        <Row label="Date">{dayTime(payment.paidAt)}</Row>
        <Row label="Member">
          {open("members", member.id, member.name)}, {formatPhone(member.phone)}
        </Row>
        {original ? <Row label="Refund of">Receipt {open("payments", original.id, original.receiptNumber)}</Row> : null}
        <Row label="For">
          {/* The note of a refund only repeats which receipt it gives back. */}
          {term ? `${term.plan}, ${termDates(term)}` : ((original ?? payment).note ?? "Other sale")}
        </Row>
        {term && payment.note && !refund ? <Row label="Note">{payment.note}</Row> : null}
        <Row label={refund ? "Given back by" : "Paid by"}>{METHOD_OPTIONS.find((option) => option.value === payment.method)?.label}</Row>
        {givenBack ? (
          <Row label="Refunded">
            In full on {longDay(indiaDay(new Date(givenBack.paidAt)))}, receipt {open("payments", givenBack.id, givenBack.receiptNumber)}
          </Row>
        ) : null}
        {receivedBy ? <Row label={refund ? "Handled by" : "Received by"}>{receivedBy.name}</Row> : null}
        {term ? (
          <Row label={`Still due on this plan, as of ${longDay(indiaDay())}`}>
            {term.due > 0 ? rupees(term.due) : endedEarly(term) ? `Nothing. The plan ended early on ${longDay(term.cancelledOn!)}.` : "Nothing"}
          </Row>
        ) : null}
      </dl>
    </article>
  );
}
