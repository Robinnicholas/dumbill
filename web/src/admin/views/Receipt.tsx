import { Link } from "@payloadcms/ui";
import type { AdminViewServerProps } from "payload";
import { DESK_ROLES, hasRole } from "../../access/gym.ts";
import { loadReceipt } from "../payments/loadReceipt.ts";
import { ReceiptSheet } from "../payments/ReceiptSheet.tsx";
import { MAIN_BUTTON } from "../ui/button.ts";
import { AdminPage } from "../ui/Page.tsx";
import { PrintButton } from "./PrintButton.tsx";

/** The printable receipt at /admin/receipt/<payment id or receipt number>. */
export async function Receipt(view: AdminViewServerProps) {
  const { payload, user } = view.initPageResult.req;
  const key = decodeURIComponent(String(view.params?.segments?.[1] ?? ""));
  // Signed out: the frame sends them to the login page.
  const receipt = user ? await loadReceipt(payload, user, key) : null;
  if (!receipt) {
    // The same words for another gym's receipt as for one that was never made.
    return hasRole(user, DESK_ROLES) ? (
      <AdminPage view={view} title="No such receipt" intro={`There is no receipt ${key.slice(0, 40)} in this gym. Check the number, or look for it under Payments.`}>
        <Link className={MAIN_BUTTON} href="/admin/collections/payments">
          Open payments
        </Link>
      </AdminPage>
    ) : (
      <AdminPage view={view} title="Receipts are kept at the front desk" intro="Your role does not show money. Ask the front desk or a manager for this receipt.">
        <Link className={MAIN_BUTTON} href="/admin">
          Open the dashboard
        </Link>
      </AdminPage>
    );
  }
  return (
    <AdminPage view={view} title={receipt.payment.amount < 0 ? "Refund receipt" : "Receipt"} actions={<PrintButton />}>
      <ReceiptSheet receipt={receipt} />
    </AdminPage>
  );
}
