import type { Payload } from "payload";
import type { User } from "../../payload-types.ts";

export interface PlanChoice {
  id: string;
  name: string;
  months: number;
  price: number;
}

export interface TrainerChoice {
  id: string;
  name: string;
}

/** The plans on sale, shortest first. */
export async function loadPlanChoices(payload: Payload, user: User): Promise<PlanChoice[]> {
  const { docs } = await payload.find({
    collection: "plans",
    where: { active: { equals: true } },
    sort: "months",
    depth: 0,
    pagination: false,
    overrideAccess: false,
    user,
  });
  return docs.map(({ id, name, months, price }) => ({ id, name, months, price }));
}

/** What the join dialog lets the desk choose from. */
export async function loadJoinChoices(payload: Payload, user: User): Promise<{ plans: PlanChoice[]; trainers: TrainerChoice[] }> {
  const [plans, trainers] = await Promise.all([
    loadPlanChoices(payload, user),
    payload.find({
      collection: "users",
      where: { and: [{ role: { equals: "trainer" } }, { active: { equals: true } }] },
      sort: "name",
      depth: 0,
      pagination: false,
      overrideAccess: false,
      user,
    }),
  ]);
  return { plans, trainers: trainers.docs.map(({ id, name }) => ({ id, name })) };
}
