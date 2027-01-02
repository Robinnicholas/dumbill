import type { CollectionConfig } from "payload";
import { gymField, nobody, ownGym, sameGym, setGym } from "../access/gym.ts";
import { dayField, reachThrough } from "./fields.ts";

export const Attendance: CollectionConfig = {
  slug: "attendance",
  labels: { singular: "Check-in", plural: "Check-ins" },
  admin: {
    useAsTitle: "member",
    // Reached from a member's page. Left out of the menu and the dashboard's cards.
    group: false,
    defaultColumns: ["member", "day", "checkedInAt", "by"],
    listSearchableFields: ["member.name"],
    components: { beforeListTable: ["/admin/ui/FoldedFilters#FoldedFilters"], views: { edit: { root: { Component: "/admin/records/ActivityRecords#CheckInRecord" } } } },
  },
  defaultSort: "-checkedInAt",
  lockDocuments: false,
  // Written only by checkIn in src/server/actions.ts.
  access: { read: ownGym(), create: nobody, update: nobody, delete: nobody },
  // One check-in per member per day, whoever presses the button and however fast.
  indexes: [{ fields: ["member", "day"], unique: true }],
  hooks: { beforeValidate: [setGym] },
  fields: [
    gymField,
    { name: "member", type: "relationship", relationTo: "members", required: true, index: true, filterOptions: sameGym, admin: { components: { Cell: "/admin/fields/NameCell#NameCell" } } },
    dayField("day", { required: true, index: true, admin: { description: "The calendar day in India." } }),
    { name: "checkedInAt", label: "Checked in at", type: "date", required: true, index: true, admin: { date: { pickerAppearance: "dayAndTime" } } },
    { name: "by", label: "Checked in by", type: "relationship", relationTo: "users", filterOptions: sameGym, admin: { components: { Cell: "/admin/fields/StaffCell#StaffCell" } } },
    ...reachThrough({ plan: "member.plan", trainer: "member.trainer" }),
  ],
};
