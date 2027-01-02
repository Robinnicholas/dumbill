import { Link } from "@payloadcms/ui";
import type { DefaultServerCellComponentProps } from "payload";
import { isDay } from "../../lib/india.ts";
import { longDay } from "../ui/format.ts";

/** Shows a stored day as "12 Jan 2027". As the first column of a list it opens the record. */
export function DayCell({ cellData, collectionSlug, link, rowData }: DefaultServerCellComponentProps) {
  const day = isDay(cellData) ? longDay(cellData) : "–";
  return link ? <Link href={`/admin/collections/${collectionSlug}/${rowData.id}`}>{day}</Link> : <span>{day}</span>;
}
