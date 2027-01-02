import type { Access, CollectionConfig } from "payload";
import { ALL_ROLES, DESK_ROLES, gymField, gymIdOf, hasRole, nobody, sameGym, setGym } from "../access/gym.ts";
import { CHANNEL_OPTIONS, CONTACT_KIND_OPTIONS, dayField, REPLY_OPTIONS } from "./fields.ts";

// The follow-up log. "Opened in WhatsApp" means staff opened a chat with the message
// typed in; nothing here can know whether it was sent.
// Trainers see no money, so they do not see who was reminded about money either.
const readLog: Access = ({ req: { user } }) => {
  if (!hasRole(user, ALL_ROLES)) return false;
  const own = { gym: { equals: gymIdOf(user) } };
  return hasRole(user, DESK_ROLES) ? own : { and: [own, { kind: { not_equals: "dues" } }] };
};

export const Contacts: CollectionConfig = {
  slug: "contacts",
  labels: { singular: "Follow-up", plural: "Follow-up log" },
  admin: {
    useAsTitle: "member",
    // Reached from a member's page. Left out of the menu and the dashboard's cards.
    group: false,
    defaultColumns: ["day", "member", "lead", "kind", "channel", "reply", "by"],
    listSearchableFields: ["member.name", "lead.name"],
    components: { beforeListTable: ["/admin/ui/FoldedFilters#FoldedFilters"], views: { edit: { root: { Component: "/admin/records/ActivityRecords#FollowUpRecord" } } } },
  },
  defaultSort: "-createdAt",
  lockDocuments: false,
  // Written only by logContact and recordOutcome in src/server/actions.ts.
  access: { read: readLog, create: nobody, update: nobody, delete: nobody },
  hooks: { beforeValidate: [setGym] },
  fields: [
    gymField,
    { name: "member", type: "relationship", relationTo: "members", index: true, filterOptions: sameGym, admin: { components: { Cell: "/admin/fields/NameCell#NameCell" } } },
    { name: "lead", type: "relationship", relationTo: "leads", index: true, filterOptions: sameGym, admin: { components: { Cell: "/admin/fields/NameCell#NameCell" } } },
    dayField("day", { required: true, index: true }),
    { name: "kind", label: "About", type: "select", required: true, options: CONTACT_KIND_OPTIONS },
    { name: "channel", label: "How", type: "select", required: true, options: CHANNEL_OPTIONS },
    { name: "step", type: "text", admin: { hidden: true } },
    { name: "reply", label: "Outcome", type: "select", options: REPLY_OPTIONS },
    { name: "by", type: "relationship", relationTo: "users", filterOptions: sameGym, admin: { components: { Cell: "/admin/fields/StaffCell#StaffCell" } } },
  ],
};
