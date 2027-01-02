import { ValidationError, type CollectionConfig } from "payload";
import { derived, DESK_ROLES, gymField, hasRole, idOf, nobody, ownGym, sameGym, setGym } from "../access/gym.ts";
import { cleanPhone } from "../lib/actions.ts";
import { lockBeforeUpdate } from "../server/locks.ts";
import { whoHasPhone } from "../server/phones.ts";
import { dayField, rupeeField, WEEKDAY_OPTIONS } from "./fields.ts";
import { staffField } from "./staffField.ts";

// Shown as list columns and in the summary at the top of the member's page, so not again as form fields.
const IN_SUMMARY = { readOnly: true, components: { Field: "/admin/fields/Nothing#Nothing" } };

export const Members: CollectionConfig = {
  slug: "members",
  admin: {
    useAsTitle: "name",
    group: "People",
    defaultColumns: ["name", "phone", "plan", "planEndsOn", "dueAmount", "lastVisitOn", "trainer", "whatsapp"],
    listSearchableFields: ["name", "phone"],
    components: { beforeListTable: ["/admin/members/MemberTabs#MemberTabs"] },
  },
  defaultSort: "name",
  lockDocuments: false,
  access: {
    read: ownGym(),
    // A member is created by joining (member, plan term and first payment together), in src/server/actions.ts.
    create: nobody,
    update: ownGym(DESK_ROLES),
    delete: nobody,
  },
  indexes: [{ fields: ["gym", "phone"], unique: true }],
  hooks: {
    beforeOperation: [lockBeforeUpdate],
    beforeValidate: [
      setGym,
      async ({ data, operation, originalDoc, req }) => {
        if (data?.phone === undefined) return data;
        const refuse = (message: string) => new ValidationError({ errors: [{ path: "phone", label: "Phone", message }] });
        const phone = cleanPhone(String(data.phone));
        if (!phone) throw refuse("Enter a 10-digit mobile number.");
        data.phone = phone;
        // A new member's number is checked in join, which also closes the lead it belonged to.
        if (operation === "update" && phone !== originalDoc.phone) {
          const taken = await whoHasPhone(req, idOf(originalDoc.gym), phone, originalDoc.id);
          if (taken) throw refuse(`${taken} already has this number.`);
        }
        return data;
      },
    ],
  },
  fields: [
    gymField,
    {
      name: "summary",
      type: "ui",
      admin: { components: { Field: "/admin/members/MemberSummary#MemberSummary" }, disableListColumn: true },
    },
    { name: "name", type: "text", required: true },
    { name: "phone", type: "text", required: true, admin: { description: "10-digit mobile number.", components: { Cell: "/admin/fields/PhoneCell#PhoneCell" } } },
    staffField("trainer", {
      role: "trainer",
      required: true,
      index: true,
      admin: { components: { Cell: "/admin/fields/StaffCell#StaffCell" } },
    }),
    {
      name: "trainingDays",
      label: "Training days",
      type: "select",
      hasMany: true,
      required: true,
      options: WEEKDAY_OPTIONS,
      admin: { description: "The days this member plans to train. A follow-up starts only when one of these is missed." },
    },
    {
      name: "messagesOk",
      label: "Agreed to messages",
      type: "checkbox",
      required: true,
      defaultValue: false,
      admin: { description: "Without this, the WhatsApp button stays off and no follow-up is suggested.", components: { Cell: "/admin/fields/YesNoCell#YesNoCell" } },
    },
    {
      name: "under18",
      label: "Under 18",
      type: "checkbox",
      defaultValue: false,
      admin: { description: "No absence follow-up, streaks or body measurements for under-18s.", components: { Cell: "/admin/fields/YesNoCell#YesNoCell" } },
    },
    dayField("joinedOn", { label: "Joined on", required: true, index: true, ...derived }),
    // The fields below are worked out from plan terms, payments and check-ins by
    // refreshMembers in src/server/derived.ts, so lists can sort and filter on them.
    {
      name: "plan",
      label: "Current plan",
      type: "relationship",
      relationTo: "plans",
      filterOptions: sameGym,
      index: true,
      ...derived,
      admin: { ...IN_SUMMARY, components: { ...IN_SUMMARY.components, Cell: "/admin/fields/NameCell#NameCell" } },
    },
    dayField("planEndsOn", { label: "Plan ends", index: true, ...derived, admin: IN_SUMMARY }),
    rupeeField("dueAmount", {
      label: "Money due",
      defaultValue: 0,
      index: true,
      // Trainers see no money, here or anywhere else.
      access: { ...derived.access, read: ({ req: { user } }) => hasRole(user, DESK_ROLES) },
      admin: IN_SUMMARY,
    }),
    dayField("lastVisitOn", { label: "Last visit", index: true, ...derived, admin: IN_SUMMARY }),
    // "Coming back" or "no answer" takes a member off the follow-up list until this day.
    dayField("snoozedUntil", { ...derived, admin: { hidden: true } }),
    {
      name: "whatsapp",
      label: "WhatsApp",
      type: "ui",
      admin: {
        components: { Field: "/admin/fields/Nothing#Nothing", Cell: "/admin/members/WhatsAppCell#WhatsAppCell" },
      },
    },
  ],
};
