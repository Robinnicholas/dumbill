import type { Endpoint, PayloadRequest } from "payload";
import { DESK_ROLES, gymIdOf, hasRole, MONEY_ROLES, type Role } from "../access/gym.ts";
import { methodLabel, sourceLabel, stageLabel } from "../admin/dashboard/labels.ts";
import { LOST_REASON_OPTIONS } from "../collections/fields.ts";
import { indiaDay } from "../lib/india.ts";
import { dbOf, type Db } from "./db.ts";
import { parseFilters, type Filters } from "./filters.ts";
import { Refused } from "./input.ts";
import { leadsForExport, paymentsForExport, type LeadExportRow, type PaymentExportRow } from "./reports.ts";

type Cell = string | number | null;
type Columns<Row> = [heading: string, value: (row: Row) => Cell][];

const KIND_LABELS = { new: "New member", renewal: "Renewal", other: "Other" };

const PAYMENT_COLUMNS: Columns<PaymentExportRow> = [
  ["Receipt number", (p) => p.receiptNumber],
  ["Paid at (India time)", (p) => p.paidAt],
  ["Member", (p) => p.member],
  ["Phone", (p) => p.phone],
  ["Plan", (p) => p.plan],
  ["Kind", (p) => KIND_LABELS[p.kind]],
  ["Method", (p) => methodLabel(p.method)],
  ["Amount (rupees)", (p) => p.amount],
  ["Note", (p) => p.note],
  ["Received by", (p) => p.receivedBy],
];

const LEAD_COLUMNS: Columns<LeadExportRow> = [
  ["Name", (l) => l.name],
  ["Phone", (l) => l.phone],
  ["Source", (l) => sourceLabel(l.source)],
  ["Stage", (l) => stageLabel(l.stage)],
  ["Goal", (l) => l.goal],
  ["Enquired on", (l) => l.enquiredOn],
  ["Next follow-up", (l) => l.followUpOn],
  ["Free trial on", (l) => l.trialOn],
  ["Joined or lost on", (l) => l.closedOn],
  ["Lost reason", (l) => LOST_REASON_OPTIONS.find((reason) => reason.value === l.lostReason)?.label ?? null],
  ["Looked after by", (l) => l.owner],
];

/**
 * One cell, safe to open in a spreadsheet. Text that starts like a formula gets a leading
 * apostrophe so it is shown and not run. Numbers are left alone: a refund has to stay -1500.
 */
function cell(value: Cell): string {
  if (value === null) return "";
  if (typeof value === "number") return String(value);
  const text = /^\s*[=+\-@]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function toCsv<Row>(columns: Columns<Row>, rows: Row[]): string {
  const lines = [columns.map(([heading]) => cell(heading)), ...rows.map((row) => columns.map(([, value]) => cell(value(row))))];
  // The mark at the start tells Excel the file is UTF-8, so names and rupee signs survive.
  return `\uFEFF${lines.map((line) => line.join(",")).join("\r\n")}\r\n`;
}

/** GET /api/gym/export/<name>.csv, with the same filters in the query string as the dashboard. */
function download<Row>(
  name: string,
  roles: readonly Role[],
  columns: Columns<Row>,
  load: (db: Db, gymId: string, filters: Filters) => Promise<Row[]>,
): Endpoint {
  return {
    path: `/gym/export/${name}.csv`,
    method: "get",
    handler: async (req: PayloadRequest) => {
      try {
        if (!req.user) throw new Refused(401, "Sign in first.");
        if (!hasRole(req.user, roles)) throw new Refused(403, "Your role cannot do this.");
        const filters = parseFilters(Object.fromEntries(req.searchParams), indiaDay());
        const rows = await load(await dbOf(req), gymIdOf(req.user), filters);
        return new Response(toCsv(columns, rows), {
          headers: {
            "Content-Type": "text/csv; charset=utf-8",
            "Content-Disposition": `attachment; filename="${name}-${filters.from}-to-${filters.to}.csv"`,
            "Cache-Control": "no-store",
          },
        });
      } catch (error) {
        if (error instanceof Refused) return Response.json({ error: error.message }, { status: error.status });
        throw error;
      }
    },
  };
}

/** CSV downloads of the filtered payments and leads. */
export const exportEndpoints: Endpoint[] = [
  download("payments", MONEY_ROLES, PAYMENT_COLUMNS, paymentsForExport),
  download("leads", DESK_ROLES, LEAD_COLUMNS, leadsForExport),
];
