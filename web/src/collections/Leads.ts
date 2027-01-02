import { ValidationError, type CollectionBeforeChangeHook, type CollectionConfig } from "payload";
import { DESK_ROLES, gymField, idOf, MONEY_ROLES, ownGym, role, sameGym, setGym } from "../access/gym.ts";
import { cleanPhone } from "../lib/actions.ts";
import { addDays } from "../lib/dates.ts";
import { GOALS } from "../lib/goals.ts";
import { indiaDay } from "../lib/india.ts";
import { lockBeforeUpdate } from "../server/locks.ts";
import { whoHasPhone } from "../server/phones.ts";
import { dayField, LOST_REASON_OPTIONS, SOURCE_OPTIONS, STAGE_OPTIONS } from "./fields.ts";
import { staffField } from "./staffField.ts";

function refuse(path: string, label: string, message: string): never {
  throw new ValidationError({ errors: [{ path, label, message }] });
}

// The stage rules live here, so they hold whether a lead is changed on the board,
// in the list or through the API.
const stageRules: CollectionBeforeChangeHook = async ({ data, operation, originalDoc, req }) => {
  const today = indiaDay();
  const before = operation === "update" ? originalDoc : undefined;

  if (data.phone !== undefined) {
    data.phone = cleanPhone(String(data.phone)) ?? refuse("phone", "Phone", "Enter a 10-digit mobile number.");
  }
  if (operation === "create") {
    data.stage ??= "new";
    data.enquiredOn ??= today;
    // A website visitor is waiting for a call. A walk-in has just been spoken to.
    data.followUpOn ??= data.source === "website" ? today : addDays(today, 1);
  }

  const stage = data.stage ?? before?.stage;
  const moved = stage !== before?.stage;
  if (stage === "joined" && moved && !req.context.converting) {
    refuse("stage", "Stage", "On the lead board, move this lead to Joined. That also records the plan and the first payment.");
  }
  if (before?.stage === "joined" && moved) refuse("stage", "Stage", "This lead has already joined.");
  // A lost lead gives its number up, so it has to be free again when they come back.
  const phone = data.phone ?? before?.phone;
  if (phone !== before?.phone || (moved && before?.stage === "lost" && stage !== "joined")) {
    const taken = await whoHasPhone(req, idOf(data.gym ?? before?.gym), phone, before?.id);
    if (taken) refuse("phone", "Phone", `${taken} already has this number.`);
  }
  if (stage === "trial" && !(data.trialOn ?? before?.trialOn)) refuse("trialOn", "Free trial on", "Pick the day of the free trial.");
  if (stage === "lost" && !(data.lostReason ?? before?.lostReason)) refuse("lostReason", "Why lost", "Say why this lead was lost.");

  if (moved && stage !== "new" && !before?.contactedOn) data.contactedOn ??= today;
  if (moved && (stage === "lost" || stage === "joined")) data.closedOn = today;
  if (moved && stage !== "lost" && stage !== "joined") data.closedOn = null;
  if (moved && stage !== "lost") data.lostReason = null;
  return data;
};

export const Leads: CollectionConfig = {
  slug: "leads",
  // A copy would share its phone number with the lead it was made from, which the rules refuse.
  disableDuplicate: true,
  // Payload saves the records of a bulk edit side by side, so two lost leads with one number would not see each other.
  disableBulkEdit: true,
  admin: {
    useAsTitle: "name",
    group: "People",
    defaultColumns: ["name", "phone", "source", "stage", "followUpOn", "enquiredOn", "owner", "whatsapp"],
    listSearchableFields: ["name", "phone"],
    components: { beforeListTable: ["/admin/leads/LeadTabs#LeadTabs"] },
  },
  defaultSort: "-enquiredOn",
  lockDocuments: false,
  access: {
    read: ownGym(),
    create: role(DESK_ROLES),
    update: ownGym(DESK_ROLES),
    delete: ownGym(MONEY_ROLES),
  },
  hooks: { beforeOperation: [lockBeforeUpdate], beforeValidate: [setGym], beforeChange: [stageRules] },
  fields: [
    gymField,
    { name: "name", type: "text", required: true, maxLength: 80 },
    { name: "phone", type: "text", required: true, admin: { components: { Cell: "/admin/fields/PhoneCell#PhoneCell" } } },
    { name: "source", type: "select", required: true, options: SOURCE_OPTIONS, index: true },
    { name: "stage", type: "select", required: true, options: STAGE_OPTIONS, defaultValue: "new", index: true },
    { name: "goal", type: "select", options: GOALS.map((goal) => ({ label: goal, value: goal })) },
    dayField("enquiredOn", { label: "Enquired on", index: true, admin: { description: "Filled in with today when left empty." } }),
    dayField("followUpOn", { label: "Next follow-up", index: true }),
    dayField("trialOn", { label: "Free trial on" }),
    staffField("owner", { label: "Looked after by", admin: { components: { Cell: "/admin/fields/StaffCell#StaffCell" } } }),
    { name: "lostReason", label: "Why lost", type: "select", options: LOST_REASON_OPTIONS, admin: { condition: (data) => data?.stage === "lost" } },
    { name: "note", type: "textarea" },
    dayField("contactedOn", { label: "First contacted", access: { create: () => false, update: () => false }, admin: { readOnly: true } }),
    dayField("closedOn", { label: "Joined or lost on", index: true, access: { create: () => false, update: () => false }, admin: { readOnly: true } }),
    {
      name: "member",
      label: "Joined as",
      type: "relationship",
      relationTo: "members",
      filterOptions: sameGym,
      access: { create: () => false, update: () => false },
      admin: { readOnly: true, components: { Cell: "/admin/fields/NameCell#NameCell" } },
    },
    {
      name: "whatsapp",
      label: "WhatsApp",
      type: "ui",
      admin: { components: { Field: "/admin/fields/Nothing#Nothing", Cell: "/admin/leads/LeadWhatsAppCell#LeadWhatsAppCell" } },
    },
  ],
};
