import type { CollectionConfig } from "payload";
import { DESK_ROLES, gymField, nobody, ownGym, sameGym, setGym } from "../access/gym.ts";
import { METHOD_OPTIONS, reachThrough, requestFields } from "./fields.ts";

export const Payments: CollectionConfig = {
  slug: "payments",
  admin: {
    useAsTitle: "receiptNumber",
    group: "Money",
    defaultColumns: ["receiptNumber", "paidAt", "member", "amount", "kind", "method", "receipt"],
    listSearchableFields: ["receiptNumber", "member.name"],
    components: {
      beforeListTable: ["/admin/payments/PaymentTabs#PaymentTabs"],
      views: { edit: { root: { Component: "/admin/payments/PaymentRecord#PaymentRecord" } } },
    },
  },
  defaultSort: "-paidAt",
  lockDocuments: false,
  // Written only by join, renew, takePayment and refund in src/server/actions.ts.
  access: { read: ownGym(DESK_ROLES), create: nobody, update: nobody, delete: nobody },
  indexes: [
    { fields: ["gym", "receiptNumber"], unique: true },
    { fields: ["gym", "requestId"], unique: true },
  ],
  hooks: { beforeValidate: [setGym] },
  fields: [
    gymField,
    {
      name: "receipt",
      type: "ui",
      admin: {
        components: { Field: "/admin/fields/Nothing#Nothing", Cell: "/admin/payments/ReceiptCell#ReceiptCell" },
      },
    },
    { name: "receiptNumber", label: "Receipt number", type: "text", required: true },
    { name: "member", type: "relationship", relationTo: "members", required: true, index: true, filterOptions: sameGym, admin: { components: { Cell: "/admin/fields/NameCell#NameCell" } } },
    {
      name: "membership",
      label: "Plan sold",
      type: "relationship",
      relationTo: "memberships",
      index: true,
      filterOptions: sameGym,
      // A plan term has no name of its own. The payment's page shows its plan instead, and the receipt its dates.
      admin: { components: { Field: "/admin/fields/Nothing#Nothing" }, disableListColumn: true },
    },
    {
      name: "kind",
      label: "For",
      type: "select",
      required: true,
      options: [
        { label: "New member", value: "new" },
        { label: "Renewal", value: "renewal" },
        { label: "Other", value: "other" },
      ],
    },
    { name: "method", type: "select", required: true, options: METHOD_OPTIONS },
    {
      // Whole rupees. A refund is its own row with a negative amount, so sums stay simple.
      name: "amount",
      type: "number",
      required: true,
      validate: (value: unknown) => (Number.isInteger(value) && value !== 0) || "Use whole rupees.",
      admin: { components: { Cell: "/admin/fields/RupeeCell#RupeeCell" } },
    },
    { name: "paidAt", label: "Paid at", type: "date", required: true, index: true, admin: { date: { pickerAppearance: "dayAndTime" } } },
    {
      name: "refundOf",
      label: "Refund of",
      type: "relationship",
      relationTo: "payments",
      filterOptions: sameGym,
      admin: { description: "The payment this row gives back." },
    },
    { name: "note", type: "text" },
    { name: "receivedBy", label: "Received by", type: "relationship", relationTo: "users", filterOptions: sameGym, admin: { components: { Cell: "/admin/fields/StaffCell#StaffCell" } } },
    ...requestFields,
    ...reachThrough({ plan: "membership.plan", trainer: "member.trainer" }),
  ],
};
