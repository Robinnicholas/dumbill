import { Link } from "@payloadcms/ui";
import type { DefaultServerCellComponentProps, Payload, RelationshipField } from "payload";
import { cache } from "react";
import { idOf } from "../../access/gym.ts";

type Named = "members" | "leads" | "plans";

/** Names by id, of the gym the listed row belongs to. Everybody who sees the row may read them. */
const loadNames = cache(async (payload: Payload, collection: Named, gymId: string): Promise<Map<string, string>> => {
  const { docs } = await payload.find({
    collection,
    where: { gym: { equals: gymId } },
    select: { name: true },
    depth: 0,
    limit: 0,
    overrideAccess: true,
  });
  return new Map(docs.map(({ id, name }) => [id, name]));
});

/**
 * The name of the member, lead or plan a row is about. Payload's own cell asks for names one screen at a time
 * and sometimes never does, which would read as "nobody". As the first column it opens the record.
 */
export async function NameCell({ cellData, collectionSlug, field, link, payload, rowData }: DefaultServerCellComponentProps) {
  const names = cellData && rowData?.gym ? await loadNames(payload, (field as RelationshipField).relationTo as Named, idOf(rowData.gym)) : null;
  const name = names?.get(idOf(cellData)) ?? "–";
  return link ? <Link href={`/admin/collections/${collectionSlug}/${rowData.id}`}>{name}</Link> : <span>{name}</span>;
}
