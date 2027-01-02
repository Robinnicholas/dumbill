import type { Access, CollectionBeforeValidateHook, Field, FilterOptionsProps, Where } from "payload";
import type { User } from "../payload-types.ts";

// Every business record belongs to one gym. These are the only places that decide
// which gym a signed-in person may read or write, so each collection reuses them.

export type Role = User["role"];

export const ALL_ROLES: readonly Role[] = ["owner", "manager", "trainer", "frontdesk"];
/** Roles that may see revenue totals. */
export const MONEY_ROLES: readonly Role[] = ["owner", "manager"];
/** Roles that run the front desk: joining, renewing, taking payments. */
export const DESK_ROLES: readonly Role[] = ["owner", "manager", "frontdesk"];
/** Roles that may read health data. */
export const HEALTH_ROLES: readonly Role[] = ["owner", "manager", "trainer"];

type MaybeUser = Pick<User, "gym" | "role" | "active"> | null | undefined;

export function idOf(value: string | { id: string }): string {
  return typeof value === "object" ? value.id : value;
}

export function gymIdOf(user: Pick<User, "gym">): string {
  return idOf(user.gym);
}

/** Somebody who has been switched off has no role any more, whatever their record says. */
export function hasRole<T extends MaybeUser>(user: T, roles: readonly Role[]): user is NonNullable<T> {
  return !!user && user.active === true && roles.includes(user.role);
}

/** Read, update or delete: these roles, and only records of their own gym. */
export function ownGym(roles: readonly Role[] = ALL_ROLES): Access {
  return ({ req: { user } }) => (hasRole(user, roles) ? { gym: { equals: gymIdOf(user) } } : false);
}

/** Create: these roles. The new record's gym is then forced by setGym. */
export function role(roles: readonly Role[] = ALL_ROLES): Access {
  return ({ req: { user } }) => hasRole(user, roles);
}

/** Records that change only through the server functions in src/server. */
export const nobody: Access = () => false;

/** The gym a record belongs to. Set from the signed-in user and never taken from input. */
export const gymField: Field = {
  name: "gym",
  type: "relationship",
  relationTo: "gyms",
  required: true,
  index: true,
  access: { create: () => false, update: () => false },
  admin: { hidden: true },
};

export const setGym: CollectionBeforeValidateHook = ({ data, operation, originalDoc, req }) => {
  if (!data || !req.user) return data;
  // A new record joins the user's gym. An existing one stays in the gym it is in.
  data.gym = operation === "create" ? gymIdOf(req.user) : idOf(originalDoc.gym);
  return data;
};

/** Limits a relationship to records of the same gym. Payload checks this on the server when saving. */
export function sameGym({ data, user }: Pick<FilterOptionsProps, "data" | "user">): Where | false {
  const gym = data?.gym ?? (user as Pick<User, "gym"> | null)?.gym;
  return gym ? { gym: { equals: idOf(gym) } } : false;
}

/** A field the server works out. Nobody types it in. */
export const derived = {
  access: { create: () => false, update: () => false },
  admin: { readOnly: true },
} as const;
