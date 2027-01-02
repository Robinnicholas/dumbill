import { ValidationError, type CollectionConfig } from "payload";
import { gymField, HEALTH_ROLES, idOf, MONEY_ROLES, ownGym, role, sameGym, setGym } from "../access/gym.ts";
import { dayField, memberAsked } from "./fields.ts";

// Health data sits apart from the member record, so a whole role (front desk)
// can be kept out of it with one collection rule.
export const Measurements: CollectionConfig = {
  slug: "measurements",
  admin: {
    useAsTitle: "member",
    // Opened from a member's page, so not in the menu or on the dashboard's cards.
    group: false,
    defaultColumns: ["member", "day", "weightKg", "waistCm"],
    listSearchableFields: ["member.name"],
    components: { beforeListTable: ["/admin/ui/FoldedFilters#FoldedFilters"] },
  },
  defaultSort: "-day",
  lockDocuments: false,
  access: {
    read: ownGym(HEALTH_ROLES),
    create: role(HEALTH_ROLES),
    update: ownGym(HEALTH_ROLES),
    delete: ownGym(MONEY_ROLES),
  },
  hooks: {
    beforeValidate: [setGym],
    beforeChange: [
      async ({ data, req }) => {
        if (!data.member || !data.gym) return data;
        // Looked up inside the record's own gym, so the reply says nothing about another gym's members.
        // A member from elsewhere is then refused by the relationship check like any unknown id.
        const found = await req.payload.find({
          collection: "members",
          where: { and: [{ id: { equals: idOf(data.member) } }, { gym: { equals: idOf(data.gym) } }] },
          depth: 0,
          limit: 1,
          overrideAccess: true,
          req,
        });
        if (found.docs[0]?.under18) {
          throw new ValidationError({ errors: [{ path: "member", message: "No body measurements for under-18s." }] });
        }
        return data;
      },
    ],
  },
  fields: [
    gymField,
    {
      name: "title",
      type: "ui",
      admin: { components: { Field: "/admin/records/MeasurementTitle#MeasurementTitle" }, disableListColumn: true },
    },
    { name: "member", type: "relationship", relationTo: "members", required: true, index: true, filterOptions: sameGym, defaultValue: memberAsked, admin: { components: { Cell: "/admin/fields/NameCell#NameCell" } } },
    dayField("day", { required: true }),
    { name: "weightKg", label: "Weight (kg)", type: "number", min: 20, max: 300 },
    { name: "waistCm", label: "Waist (cm)", type: "number", min: 30, max: 250 },
  ],
};
