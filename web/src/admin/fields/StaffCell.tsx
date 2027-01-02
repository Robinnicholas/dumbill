import type { DefaultServerCellComponentProps } from "payload";
import { idOf } from "../../access/gym.ts";
import { loadStaffNames } from "../data.ts";

/** A staff member's name in a list, or a dash when nobody is set. */
export async function StaffCell({ cellData, payload, rowData }: DefaultServerCellComponentProps) {
  if (!cellData || !rowData?.gym) return <span>–</span>;
  const names = await loadStaffNames(payload, idOf(rowData.gym));
  return <span>{names.get(idOf(cellData)) ?? "–"}</span>;
}
