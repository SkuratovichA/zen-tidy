import { match } from "ts-pattern";
import { fail, isRecord, ok, tryCatch } from "./domain.ts";
import type { PlannedGroup, Result } from "./domain.ts";

export type PlanProblem = "no-json" | "unfinished-json" | "no-groups";

export const describePlanProblem = (problem: PlanProblem): string =>
  match(problem)
    .with("no-json", () => "The model's reply holds no JSON.")
    .with("unfinished-json", () => "The model's reply holds unfinished JSON.")
    .with("no-groups", () => 'The model\'s reply has no "groups" list.')
    .exhaustive();

/**
 * The JSON object or array in a reply that may be wrapped in prose or a code fence.
 * It starts at the first opening bracket and ends at the first matching closing bracket
 * that makes the text between them parse, so a bracket inside a string cannot end it early.
 */
export function extractJson(text: string): Result<unknown, "no-json" | "unfinished-json"> {
  const start = text.search(/[{[]/);
  if (start < 0) return fail("no-json");
  const close = text[start] === "{" ? "}" : "]";
  const ends = [...text.matchAll(/[}\]]/g)].filter(found => found.index > start && found[0] === close).map(found => found.index);
  const parsed = ends
    .values()
    .map(end => tryCatch<unknown>(() => JSON.parse(text.slice(start, end + 1))))
    .find(attempt => attempt.ok);
  if (parsed?.ok) return ok(parsed.value);
  return fail(ends.length ? "no-json" : "unfinished-json");
}

export interface PlanContext {
  /** How many tabs were sent; valid ids are 0 to tabCount - 1. */
  readonly tabCount: number;
  readonly existingGroupNames: readonly string[];
}

const groupsOf = (parsed: unknown): readonly unknown[] | null => {
  if (Array.isArray(parsed)) return parsed;
  if (isRecord(parsed) && Array.isArray(parsed.groups)) return parsed.groups;
  return null;
};

const idsOf = (raw: Record<string, unknown>): readonly unknown[] => {
  if (Array.isArray(raw.tabs)) return raw.tabs;
  if (Array.isArray(raw.tabIds)) return raw.tabIds;
  return [];
};

/**
 * Turns a model reply into a plan that is safe to apply: unknown and repeated tab ids are dropped,
 * same-named groups are merged, a name matching an existing group takes that group's spelling, and
 * a new group with a single tab is dropped (one tab may still join an existing group).
 */
export function parsePlan(text: string, { tabCount, existingGroupNames }: PlanContext): Result<PlannedGroup[], PlanProblem> {
  const json = extractJson(text);
  if (!json.ok) return json;
  const rawGroups = groupsOf(json.value);
  if (!rawGroups) return fail("no-groups");

  const existingByKey = new Map(existingGroupNames.map(name => [name.trim().toLowerCase(), name]));
  const used = new Set<number>();
  const byKey = new Map<string, { name: string; existing: boolean; tabIds: number[] }>();
  for (const raw of rawGroups) {
    if (!isRecord(raw) || typeof raw.name !== "string" || !raw.name.trim()) continue;
    const key = raw.name.trim().toLowerCase();
    const group = byKey.get(key) ?? {
      name: existingByKey.get(key) ?? raw.name.trim(),
      existing: existingByKey.has(key),
      tabIds: [],
    };
    for (const id of idsOf(raw)) {
      if (typeof id !== "number" || !Number.isInteger(id) || id < 0 || id >= tabCount || used.has(id)) continue;
      used.add(id);
      group.tabIds.push(id);
    }
    byKey.set(key, group);
  }
  return ok([...byKey.values()].filter(group => group.tabIds.length >= (group.existing ? 1 : 2)));
}
