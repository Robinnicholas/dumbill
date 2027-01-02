import type { CollectionConfig } from "payload";
import { gymField, MONEY_ROLES, ownGym, role, sameGym, setGym } from "../access/gym.ts";
import { indiaDay } from "../lib/india.ts";
import { dayField, memberAsked } from "./fields.ts";
import { staffField } from "./staffField.ts";

export const Tasks: CollectionConfig = {
  slug: "tasks",
  admin: { useAsTitle: "text", group: false, defaultColumns: ["text", "member", "assignee", "createdOn", "done"], listSearchableFields: ["text", "member.name"] },
  defaultSort: "-createdOn",
  lockDocuments: false,
  access: {
    read: ownGym(),
    create: role(),
    update: ownGym(),
    delete: ownGym(MONEY_ROLES),
  },
  hooks: {
    beforeValidate: [setGym],
    beforeChange: [
      ({ data, operation }) => {
        if (operation === "create") data.createdOn ??= indiaDay();
        return data;
      },
    ],
  },
  fields: [
    gymField,
    { name: "member", type: "relationship", relationTo: "members", required: true, index: true, filterOptions: sameGym, defaultValue: memberAsked, admin: { components: { Cell: "/admin/fields/NameCell#NameCell" } } },
    { name: "text", label: "What to do", type: "text", required: true },
    staffField("assignee", { label: "Who", required: true, admin: { components: { Cell: "/admin/fields/StaffCell#StaffCell" } } }),
    dayField("createdOn", { label: "Created on" }),
    { name: "done", type: "checkbox", defaultValue: false, index: true, admin: { components: { Cell: "/admin/fields/YesNoCell#YesNoCell" } } },
  ],
};
