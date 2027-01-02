import type { CollectionConfig } from "payload";
import { DESK_ROLES, gymField, hasRole, MONEY_ROLES, nobody, ownGym, role, setGym } from "../access/gym.ts";
import { rupeeField } from "./fields.ts";

export const Plans: CollectionConfig = {
  slug: "plans",
  admin: { useAsTitle: "name", group: "Money", defaultColumns: ["name", "months", "price", "active"] },
  lockDocuments: false,
  access: {
    read: ownGym(),
    create: role(MONEY_ROLES),
    update: ownGym(MONEY_ROLES),
    // Past memberships point at their plan. Switch a plan off instead of deleting it.
    delete: nobody,
  },
  hooks: { beforeValidate: [setGym] },
  fields: [
    gymField,
    { name: "name", type: "text", required: true },
    {
      name: "months",
      type: "number",
      required: true,
      // Payload ignores its own `min` and `max` once a field has a `validate`.
      validate: (value: unknown) =>
        (Number.isInteger(value) && (value as number) >= 1 && (value as number) <= 36) || "Use whole months, from 1 to 36.",
    },
    // Trainers see plan names, and no money.
    rupeeField("price", { required: true, access: { read: ({ req: { user } }) => hasRole(user, DESK_ROLES) } }),
    { name: "active", type: "checkbox", defaultValue: true, admin: { description: "Offered to new and renewing members.", components: { Cell: "/admin/fields/YesNoCell#YesNoCell" } } },
  ],
};
