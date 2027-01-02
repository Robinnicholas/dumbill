import { Link } from "@payloadcms/ui";
import type { DocumentViewServerProps } from "payload";
import { hasRole, MONEY_ROLES } from "../../access/gym.ts";
import { METHOD_OPTIONS } from "../../collections/fields.ts";
import { indiaDay } from "../../lib/india.ts";
import { RecordPage } from "../records/RecordPage.tsx";
import { MAIN_BUTTON } from "../ui/button.ts";
import { loadReceipt } from "./loadReceipt.ts";
import { receiptLink } from "./receiptLink.ts";
import { ReceiptSheet } from "./ReceiptSheet.tsx";
import { RefundButton } from "./RefundButton.tsx";

/** A payment's page: what its receipt says, printing it, and for the owner and manager giving it back. */
export async function PaymentRecord({ doc, initPageResult }: DocumentViewServerProps) {
  const { payload, user } = initPageResult.req;
  const receipt = user ? await loadReceipt(payload, user, String(doc.id)) : null;
  if (!user || !receipt) return null;
  const { payment, member, givenBack, term } = receipt;
  const refund = payment.amount < 0;

  return (
    <RecordPage
      list={{ label: "Payments", href: "/admin/collections/payments" }}
      title={`${refund ? "Refund to" : "Payment from"} ${member.name}`}
      short={payment.receiptNumber}
      actions={
        <>
          {hasRole(user, MONEY_ROLES) && !refund && !givenBack ? (
            <RefundButton
              paymentId={payment.id}
              receiptNumber={payment.receiptNumber}
              amount={payment.amount}
              method={METHOD_OPTIONS.find((option) => option.value === payment.method)?.label ?? ""}
              memberName={member.name}
              plan={term && !term.cancelledOn ? term.plan : null}
              planOver={!!term && term.endsOn < indiaDay()}
              otherPaid={term?.otherPaid ?? 0}
            />
          ) : null}
          <Link className={MAIN_BUTTON} href={receiptLink(payment.id)}>
            Print receipt
          </Link>
        </>
      }
    >
      <ReceiptSheet receipt={receipt} linked />
      {refund || givenBack ? (
        <p className="gym-note gym-sheet__note">{refund ? "A refund cannot be refunded." : "A payment can be refunded once."}</p>
      ) : null}
    </RecordPage>
  );
}
