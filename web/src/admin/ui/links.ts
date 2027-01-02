import { isDay } from "../../lib/india.ts";

// Links from a number or a chart into the Payload list that shows the records behind it.

type Condition = [field: string, operator: string, value: string | number | boolean];

/**
 * A list URL with filters, in the shape Payload's list view reads:
 * listLink("members", [["dueAmount", "greater_than", 0]]).
 * Day fields are YYYY-MM-DD text, so "before" and "after" work on them as plain comparisons.
 */
export function listLink(collection: string, conditions: Condition[] = [], extra: Record<string, string> = {}): string {
  const query = new URLSearchParams(extra);
  conditions.forEach(([field, operator, value], i) => {
    const path = `where[or][0][and][${i}][${field}]`;
    // Payload's filter panel reads the first operator of a condition, and for a text field it
    // does not know "before" or "after": it would rewrite the condition to "equals" and empty
    // the list. Leading with "exists", which it does know, leaves the comparison alone.
    // A list of ids gets it too. Without it the members list takes them for its own "Slipping" filter,
    // and replaces them with the people who are slipping now (see quickFilters.ts).
    if ((isDay(value) && /^(less|greater)_than/.test(operator)) || operator === "in") query.set(`${path}[exists]`, "true");
    query.set(`${path}[${operator}]`, String(value));
  });
  const text = query.toString();
  return `/admin/collections/${collection}${text ? `?${text}` : ""}`;
}
