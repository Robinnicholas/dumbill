import type { CollectionConfig } from "payload";
import { DESK_ROLES, gymField, nobody, ownGym, sameGym, setGym } from "../access/gym.ts";
import { dayField, reachThrough, requestFields, rupeeField } from "./fields.ts";

// One row per term bought. A renewal adds a row; it never rewrites the last one.
export const Memberships: CollectionConfig = {
  slug: "memberships",
  labels: { singular: "Plan sold", plural: "Plans sold" },
  admin: {
    useAsTitle: "member",
    // Reached from a member's page. Left out of the menu and the dashboard's cards.
    group: false,
    defaultColumns: ["member", "plan", "kind", "startsOn", "endsOn", "price", "discount"],
    listSearchableFields: ["member.name"],
    components: { beforeListTable: ["/admin/ui/FoldedFilters#FoldedFilters"], views: { edit: { root: { Component: "/admin/records/TermRecord#TermRecord" } } } },
  },
  lockDocuments: false,
  // Written only by join, renew, pause and refund in src/server/actions.ts.
  access: { read: ownGym(DESK_ROLES), create: nobody, update: nobody, delete: nobody },
  indexes: [{ fields: ["gym", "requestId"], unique: true }],
  hooks: { beforeValidate: [setGym] },
  fields: [
    gymField,
    { name: "member", type: "relationship", relationTo: "members", required: true, index: true, filterOptions: sameGym, admin: { components: { Cell: "/admin/fields/NameCell#NameCell" } } },
    { name: "plan", type: "relationship", relationTo: "plans", required: true, index: true, filterOptions: sameGym, admin: { components: { Cell: "/admin/fields/NameCell#NameCell" } } },
    {
      name: "kind",
      type: "select",
      required: true,
      options: [
        { label: "New", value: "new" },
        { label: "Renewal", value: "renewal" },
      ],
    },
    rupeeField("price", { required: true, admin: { description: "The plan's price on the day it was sold." } }),
    rupeeField("discount", { required: true, defaultValue: 0 }),
    dayField("soldOn", { label: "Sold on", required: true, index: true }),
    dayField("startsOn", { label: "Starts on", required: true, index: true }),
    dayField("endsOn", { label: "Ends on", required: true, index: true, admin: { description: "The last day of the plan. Pauses move it later." } }),
    dayField("cancelledOn", { label: "Cancelled on", admin: { description: "Set when a refund ended the plan. Nothing more is due on it." } }),
    { name: "soldBy", label: "Sold by", type: "relationship", relationTo: "users", filterOptions: sameGym, admin: { components: { Cell: "/admin/fields/StaffCell#StaffCell" } } },
    ...requestFields,
    ...reachThrough({ trainer: "member.trainer" }),
  ],
};
