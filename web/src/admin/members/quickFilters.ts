import type { BeforeListTableServerProps, Where } from "payload";
import { mergeListSearchAndWhere, transformWhereQuery, validateWhereQuery } from "payload/shared";
import { parseSearchParams } from "@payloadcms/ui/utilities/parseSearchParams";

// Quick filters are ordinary list filters, kept in the same `where` in the URL that Payload's
// own filter panel reads and writes. Choosing one adds its conditions to whatever else is set,
// and choosing another swaps only those conditions.

export interface QuickFilter {
  key: string;
  label: string;
  /** One field each. None at all means "everything". */
  conditions: Where[];
  /** The value changes by the hour, such as a list of ids, so only its field and operator mark it as active. */
  changing?: boolean;
}

/** Filters of which one at a time can be active. */
export interface QuickFilterGroup {
  name: string;
  filters: QuickFilter[];
}

export interface ShownFilter {
  key: string;
  label: string;
  count: number;
  active: boolean;
  /** The list's whole `where` once this filter is chosen. */
  where: Where;
  /** Active, but the URL holds an older value than today's. */
  outdated: boolean;
}

export interface ShownGroup {
  name: string;
  filters: ShownFilter[];
  /** The list's whole `where` with none of this group's filters. */
  cleared: Where;
}

/**
 * A comparison on a day field. Days are text, and for text Payload's filter panel turns "less than" and the like
 * into "equals", even while it is closed. It reads only the first operator of a condition, so that one is harmless.
 */
export function dayIs(field: string, operator: "less_than" | "less_than_equal" | "greater_than_equal", day: string): Where {
  return { [field]: { exists: "true", [operator]: day } };
}

/** A list's `where` as the filter panel sees it: a record matches any group, by meeting all its conditions. */
function groupsOf(where: Where): Where[][] {
  if (Object.keys(where).length === 0) return [];
  const shaped = transformWhereQuery(where);
  return validateWhereQuery(shaped) ? (shaped.or ?? []).map((group) => group.and ?? []) : [[where]];
}

function whereOf(groups: Where[][]): Where {
  return { or: groups.map((and) => ({ and })) };
}

// Values from a URL are text, so "0" and 0 have to compare as equal.
function textOf(condition: Where, withValue: boolean): string {
  return Object.entries(condition)
    .flatMap(([field, tests]) =>
      Object.entries(tests ?? {}).map(([operator, value]) => `${field} ${operator} ${withValue ? String(value) : ""}`),
    )
    .join("&");
}

function includesAll(group: Where[], filter: QuickFilter, withValue: boolean): boolean {
  const texts = group.map((condition) => textOf(condition, withValue));
  return filter.conditions.every((condition) => texts.includes(textOf(condition, withValue)));
}

function without(group: Where[], filter: QuickFilter): Where[] {
  const own = filter.conditions.map((condition) => textOf(condition, !filter.changing));
  return group.filter((condition) => !own.includes(textOf(condition, !filter.changing)));
}

function withFilter(groups: Where[][], filter: QuickFilter): Where {
  if (filter.conditions.length === 0) return whereOf(groups);
  return whereOf(groups.length > 0 ? groups.map((group) => [...filter.conditions, ...group]) : [filter.conditions]);
}

/** Works out which filters are active and how many records each would show, as the signed-in user. */
export async function loadQuickFilters(list: BeforeListTableServerProps, groups: QuickFilterGroup[]): Promise<ShownGroup[]> {
  const { collectionConfig, payload, user } = list;
  const { where, search } = listQuery(list);
  const current = groupsOf(where);

  return Promise.all(
    groups.map(async ({ name, filters }) => {
      const active = filters.find(
        (filter) =>
          filter.conditions.length > 0 &&
          current.length > 0 &&
          current.every((group) => includesAll(group, filter, !filter.changing)),
      );
      // One group left empty would match everything, so then nothing else is being filtered.
      const stripped = active ? current.map((group) => without(group, active)) : current;
      const rest = stripped.some((group) => group.length === 0) ? [] : stripped;

      const shown = filters.map(async (filter): Promise<ShownFilter> => {
        const next = withFilter(rest, filter);
        const { totalDocs } = await payload.count({
          collection: collectionConfig.slug,
          where: mergeListSearchAndWhere({ collectionConfig, search, where: next }),
          overrideAccess: false,
          user,
        });
        return {
          key: filter.key,
          label: filter.label,
          count: totalDocs,
          active: active ? filter === active : filter.conditions.length === 0,
          where: next,
          outdated: filter === active && !current.every((group) => includesAll(group, filter, true)),
        };
      });
      return { name, filters: await Promise.all(shown), cleared: whereOf(rest) };
    }),
  );
}

/** The filters and the search text in the list's URL. */
export function listQuery({ searchParams }: Pick<BeforeListTableServerProps, "searchParams">): { where: Where; search: string } {
  const flat = new URLSearchParams();
  for (const [key, value] of Object.entries(searchParams ?? {})) {
    for (const one of Array.isArray(value) ? value : [value]) if (one !== undefined) flat.append(key, one);
  }
  const query = parseSearchParams(flat as Parameters<typeof parseSearchParams>[0]);
  return {
    where: (query.where ?? {}) as Where,
    search: typeof query.search === "string" ? query.search : "",
  };
}
