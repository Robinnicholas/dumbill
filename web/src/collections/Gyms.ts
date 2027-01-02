import type { CollectionConfig } from "payload";
import { ALL_ROLES, gymIdOf, hasRole, MONEY_ROLES, nobody } from "../access/gym.ts";
import { cleanPhone } from "../lib/actions.ts";
import { lockBeforeUpdate } from "../server/locks.ts";

const typed = (value: unknown) => String(value ?? "").trim();

export const Gyms: CollectionConfig = {
  slug: "gyms",
  labels: { singular: "Gym settings", plural: "Gym settings" },
  admin: {
    useAsTitle: "name",
    group: "Settings",
    defaultColumns: ["name", "phone", "demoWhatsappNumber"],
    hidden: ({ user }) => user?.role !== "owner",
  },
  lockDocuments: false,
  access: {
    read: ({ req: { user } }) => (hasRole(user, ALL_ROLES) ? { id: { equals: gymIdOf(user) } } : false),
    update: ({ req: { user } }) => (hasRole(user, ["owner"]) ? { id: { equals: gymIdOf(user) } } : false),
    create: nobody,
    delete: nobody,
  },
  hooks: { beforeOperation: [lockBeforeUpdate] },
  fields: [
    {
      name: "name",
      type: "text",
      required: true,
      admin: { description: "The website sends its free trial requests to the gym with this name. Have the website changed too if you change it here." },
    },
    { name: "phone", type: "text" },
    { name: "address", type: "text" },
    {
      name: "demoWhatsappNumber",
      label: "Demo WhatsApp number",
      type: "text",
      admin: {
        description:
          "For presenting only. When this is filled in, every WhatsApp button opens a chat with this number instead of the member's. Leave it empty in normal use.",
      },
      // Indian mobiles start with 6 to 9, and the demo's invented ones with 5.
      validate: (value: unknown) =>
        !typed(value) || /^[5-9]/.test(cleanPhone(typed(value)) ?? "") || "Enter a 10-digit Indian mobile number, or leave this empty.",
      hooks: {
        // Not beforeChange, which runs before `validate`. What cannot be read stays as it is, to be refused there.
        beforeValidate: [({ value }) => cleanPhone(typed(value)) ?? (typed(value) || null)],
      },
    },
    {
      name: "receiptPrefix",
      type: "text",
      required: true,
      defaultValue: "R",
      maxLength: 6,
      admin: { description: "Printed before every receipt number, for example NL-000123." },
    },
    {
      // The next receipt number. Only nextReceipt in src/server/actions.ts moves it, under a row lock.
      name: "nextReceipt",
      type: "number",
      required: true,
      defaultValue: 1,
      access: { read: ({ req: { user } }) => hasRole(user, MONEY_ROLES), create: () => false, update: () => false },
      admin: { hidden: true },
    },
  ],
};
