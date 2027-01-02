import path from "node:path";
import { fileURLToPath } from "node:url";
import { postgresAdapter } from "@payloadcms/db-postgres";
import { buildConfig } from "payload";
import { Attendance } from "./collections/Attendance.ts";
import { Contacts } from "./collections/Contacts.ts";
import { Gyms } from "./collections/Gyms.ts";
import { Leads } from "./collections/Leads.ts";
import { Measurements } from "./collections/Measurements.ts";
import { Members } from "./collections/Members.ts";
import { Memberships } from "./collections/Memberships.ts";
import { Pauses } from "./collections/Pauses.ts";
import { Payments } from "./collections/Payments.ts";
import { Plans } from "./collections/Plans.ts";
import { Tasks } from "./collections/Tasks.ts";
import { Users } from "./collections/Users.ts";
import { endpoints } from "./server/endpoints.ts";
import { whyNotDemo } from "./server/settings.ts";
import { writeOnlySessions } from "./server/staff.ts";

const dirname = path.dirname(fileURLToPath(import.meta.url));
const demoWanted = process.env.DEMO_MODE === "true";
const notDemo = whyNotDemo(process.env.DATABASE_URI);

export default buildConfig({
  admin: {
    user: "users",
    importMap: { baseDir: dirname },
    meta: {
      titleSuffix: " | Gym back office",
      robots: "noindex, nofollow",
      icons: [{ rel: "icon", type: "image/svg+xml", url: "/icon.svg" }],
    },
    // Payload's own account icon. Its first choice, Gravatar, would send a fingerprint of every email address to another company.
    avatar: "default",
    dateFormat: "d MMM yyyy, h:mm aaa",
    // In demo mode the login page arrives filled in with the owner's details, and with a real gym's database never.
    // Nobody is signed in automatically.
    autoLogin: demoWanted && !notDemo
      ? { email: process.env.DEMO_OWNER_EMAIL, password: process.env.DEMO_OWNER_PASSWORD, prefillOnly: true }
      : false,
    components: {
      beforeNavLinks: ["/admin/nav/NavLinks#NavLinks"],
      // The gym's numbers, above the cards of Payload's own dashboard.
      beforeDashboard: ["/admin/dashboard/Overview#Overview"],
      views: {
        followUps: { Component: "/admin/views/FollowUps#FollowUps", path: "/follow-ups", meta: { title: "Follow-ups" } },
        leadBoard: { Component: "/admin/views/LeadBoard#LeadBoard", path: "/lead-board", meta: { title: "Lead board" } },
        checkIn: { Component: "/admin/views/CheckIn#CheckIn", path: "/check-in", meta: { title: "Check-in" } },
        receipt: { Component: "/admin/views/Receipt#Receipt", path: "/receipt/:id", meta: { title: "Receipt" } },
      },
    },
  },
  collections: [
    Members,
    Leads,
    Payments,
    Memberships,
    Plans,
    Attendance,
    Contacts,
    Pauses,
    Measurements,
    Tasks,
    Users,
    Gyms,
  ].map((collection) => ({
    ...collection,
    admin: {
      ...collection.admin,
      // Payload's "API" tab shows a record as raw data, which is of no use to gym staff.
      hideAPIURL: true,
      // What the browser tab says on the list and on its records, where Payload would say "Editing - Member".
      meta: { title: String(collection.labels?.plural ?? collection.slug[0].toUpperCase() + collection.slug.slice(1)) },
    },
  })),
  // What a list shows in an empty cell, in place of "<No Lost Reason>".
  i18n: { translations: { en: { general: { noLabel: "–" } } } },
  endpoints,
  db: postgresAdapter({
    idType: "uuid",
    // The schema is built by the committed migrations only, never pushed from the config.
    push: false,
    migrationDir: path.resolve(dirname, "migrations"),
    pool: { connectionString: process.env.DATABASE_URI },
  }),
  onInit: (payload) => {
    writeOnlySessions(payload);
    if (demoWanted && notDemo) payload.logger.warn(`DEMO_MODE is on, but the login page stays empty: ${notDemo}`);
  },
  secret: process.env.PAYLOAD_SECRET ?? "",
  csrf: ["http://localhost:3310", "http://127.0.0.1:3310"],
  telemetry: false,
  typescript: { outputFile: path.resolve(dirname, "payload-types.ts") },
});
