import { Pill } from "@payloadcms/ui";
import type { DefaultServerCellComponentProps } from "payload";
import { rupees } from "../ui/format.ts";

/** Shows whole rupees in Indian grouping. A negative amount is a refund, and nothing is a dash. */
export function RupeeCell({ cellData }: DefaultServerCellComponentProps) {
  if (typeof cellData !== "number" || cellData === 0) return <span>–</span>;
  if (cellData < 0) return <Pill pillStyle="error" size="small">{`Refund ${rupees(-cellData)}`}</Pill>;
  return <span style={{ fontVariantNumeric: "tabular-nums" }}>{rupees(cellData)}</span>;
}
