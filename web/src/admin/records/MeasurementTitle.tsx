import type { UIFieldServerProps } from "payload";
import { idOf } from "../../access/gym.ts";
import { RecordTitle } from "./RecordTitle.tsx";

export async function MeasurementTitle({ data, id, req }: UIFieldServerProps) {
  const { payload, user } = req;
  if (!user) return null;
  if (!id || !data?.member) return <RecordTitle title="New measurement" />;
  const { docs } = await payload.find({
    collection: "members",
    where: { id: { equals: idOf(data.member) } },
    select: { name: true },
    limit: 1,
    depth: 0,
    overrideAccess: false,
    user,
  });
  return <RecordTitle title={docs[0] ? `Measurement of ${docs[0].name}` : "Measurement"} />;
}
