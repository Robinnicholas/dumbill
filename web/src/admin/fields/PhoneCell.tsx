import type { DefaultServerCellComponentProps } from "payload";
import { formatPhone } from "../ui/format.ts";

/** A mobile number in the list, spaced the way it is everywhere else. */
export function PhoneCell({ cellData }: DefaultServerCellComponentProps) {
  return <span style={{ fontVariantNumeric: "tabular-nums" }}>{typeof cellData === "string" ? formatPhone(cellData) : "–"}</span>;
}
