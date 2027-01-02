import type { CollectionConfig } from "payload";
import { gymField, nobody, ownGym, sameGym, setGym } from "../access/gym.ts";
import { dayField } from "./fields.ts";

export const Pauses: CollectionConfig = {
  slug: "pauses",
  admin: {
    useAsTitle: "member",
    // Reached from a member's page. Left out of the menu and the dashboard's cards.
    group: false,
    defaultColumns: ["member", "from", "until"],
    listSearchableFields: ["member.name"],
    components: { beforeListTable: ["/admin/ui/FoldedFilters#FoldedFilters"], views: { edit: { root: { Component: "/admin/records/ActivityRecords#PauseRecord" } } } },
  },
  defaultSort: "-from",
  lockDocuments: false,
  // Written only by pause, resume and checkIn in src/server/actions.ts.
  access: { read: ownGym(), create: nobody, update: nobody, delete: nobody },
  hooks: { beforeValidate: [setGym] },
  fields: [
    gymField,
    { name: "member", type: "relationship", relationTo: "members", required: true, index: true, filterOptions: sameGym, admin: { components: { Cell: "/admin/fields/NameCell#NameCell" } } },
    dayField("from", { required: true }),
    dayField("until", { required: true, admin: { description: "The last paused day." } }),
  ],
};
