import Link from "next/link";
import type { DefaultServerCellComponentProps } from "payload";
import { receiptLink } from "./receiptLink.ts";

/** The receipt link in the payments list. Payload also renders it on the payment page, where there is no row. */
export function ReceiptCell({ rowData }: Partial<DefaultServerCellComponentProps>) {
  return rowData ? <Link href={receiptLink(rowData.id)}>Receipt</Link> : null;
}
