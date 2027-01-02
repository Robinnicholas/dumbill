/** The printable receipt for a payment. Takes the payment's id or its receipt number. */
export function receiptLink(payment: string): string {
  return `/admin/receipt/${encodeURIComponent(payment)}`;
}
