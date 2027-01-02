import type { Field, RelationshipField, RelationshipFieldSingleValidation } from "payload";
import { relationship } from "payload/shared";
import { sameGym, type Role } from "../access/gym.ts";

type StaffOptions = Partial<Omit<RelationshipField, "name" | "type" | "relationTo" | "filterOptions" | "validate">> & { role?: Role };

const mayBeChosen: RelationshipFieldSingleValidation = (value, args) => (value && value === args.previousValue ? true : relationship(value, args));

/** Somebody who works at this gym. Only people who can still sign in may be chosen, but a record keeps whoever it has. */
export function staffField(name: string, { role, ...options }: StaffOptions = {}): Field {
  return {
    name,
    type: "relationship",
    relationTo: "users",
    filterOptions: (args) => {
      const gym = sameGym(args);
      return gym && { and: [gym, { active: { equals: true } }, ...(role ? [{ role: { equals: role } }] : [])] };
    },
    validate: mayBeChosen,
    ...options,
  } as Field;
}
