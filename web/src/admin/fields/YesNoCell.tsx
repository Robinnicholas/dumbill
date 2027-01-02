import type { DefaultServerCellComponentProps } from "payload";

/** A tick box in a list, in words. */
export function YesNoCell({ cellData }: DefaultServerCellComponentProps) {
  return <span>{cellData ? "Yes" : "No"}</span>;
}
