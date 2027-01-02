import type { CollectionConfig, Where } from "payload";
import { ALL_ROLES, gymField, gymIdOf, hasRole, nobody, ownGym, role, setGym } from "../access/gym.ts";
import { lockBeforeUpdate } from "../server/locks.ts";
import { endSessions, lockBeforeRead, refuseDelete, refuseSwitchedOff } from "../server/staff.ts";

export const ROLE_OPTIONS = [
  { label: "Owner", value: "owner" },
  { label: "Manager", value: "manager" },
  { label: "Trainer", value: "trainer" },
  { label: "Front desk", value: "frontdesk" },
];

export const Users: CollectionConfig = {
  slug: "users",
  labels: { singular: "Staff member", plural: "Staff" },
  admin: {
    useAsTitle: "name",
    group: "Settings",
    defaultColumns: ["name", "role", "email", "active"],
    hidden: ({ user }) => user?.role !== "owner",
  },
  auth: { tokenExpiration: 60 * 60 * 12, maxLoginAttempts: 10, lockTime: 10 * 60 * 1000 },
  lockDocuments: false,
  access: {
    admin: ({ req: { user } }) => hasRole(user, ALL_ROLES),
    // Everyone sees colleagues' names: they appear beside members, leads and tasks.
    read: ownGym(),
    create: role(["owner"]),
    update: ({ req: { user } }) => {
      if (!hasRole(user, ALL_ROLES)) return false;
      const own: Where = user.role === "owner" ? { gym: { equals: gymIdOf(user) } } : { id: { equals: user.id } };
      return own;
    },
    // Their name stays on the payments they took and the people they looked after. Switch them off instead.
    delete: nobody,
    unlock: ownGym(["owner"]),
  },
  hooks: {
    beforeOperation: [refuseDelete, lockBeforeUpdate, lockBeforeRead],
    beforeValidate: [setGym],
    beforeChange: [endSessions],
    beforeLogin: [refuseSwitchedOff],
  },
  fields: [
    {
      name: "accountTitle",
      type: "ui",
      admin: { components: { Field: "/admin/records/RecordTitle#AccountTitle" }, disableListColumn: true },
    },
    { name: "name", type: "text", required: true },
    {
      name: "role",
      type: "select",
      required: true,
      options: ROLE_OPTIONS,
      defaultValue: "frontdesk",
      // An owner sets other people's roles, never their own: a gym must not end up without an owner.
      access: { update: ({ req: { user }, id }) => hasRole(user, ["owner"]) && id !== user.id },
    },
    {
      name: "active",
      label: "Can sign in",
      type: "checkbox",
      defaultValue: true,
      // As with the role: an owner who switched themselves off could not undo it.
      access: { update: ({ req: { user }, id }) => hasRole(user, ["owner"]) && id !== user.id },
      admin: {
        description:
          "Switch this off when somebody leaves. They are signed out at once and not offered for new members, leads or tasks. Give the members they train to somebody else. Staff cannot be deleted, because their name stays on past records.",
        components: { Cell: "/admin/fields/YesNoCell#YesNoCell" },
      },
    },
    gymField,
  ],
};
