import type { GroupSnapshot, MemoryExample, SharedTab } from "./domain.ts";

export const MEMORY_MAX_EXAMPLES = 10;
export const EXAMPLE_MAX_TABS = 6;

const tabKey = (tab: SharedTab): string => `${tab.title}\n${tab.url ?? ""}`;

/** Where the snapshots come from: a tidy has just made them, or they are the sidebar as it stands before the next tidy. */
export type Sighting = "applied" | "observed";

/** A hand-made group, a rename, or a tab the memory did not put there. A closed tab is not a correction. */
function wasCorrected(previous: MemoryExample | undefined, group: GroupSnapshot): boolean {
  if (!previous) return true;
  if (previous.name !== group.name) return true;
  if (previous.more) return false;
  const known = new Set(previous.tabs.map(tabKey));
  return group.tabs.slice(0, EXAMPLE_MAX_TABS).some(tab => !known.has(tabKey(tab)));
}

function toExample(previous: MemoryExample | undefined, group: GroupSnapshot, sighting: Sighting, now: number): MemoryExample {
  const corrected = sighting === "observed" ? wasCorrected(previous, group) : false;
  const untouched = sighting === "observed" && previous !== undefined && !corrected;
  return {
    groupId: group.groupId,
    name: group.name,
    tabs: group.tabs.slice(0, EXAMPLE_MAX_TABS),
    corrected: corrected || (previous?.corrected ?? false),
    at: untouched ? previous.at : now,
    ...(group.tabs.length > EXAMPLE_MAX_TABS ? { more: true as const } : {}),
  };
}

/** One space's remembered groups after seeing `groups`: newest first, ten at most. */
export function rememberExamples(
  examples: readonly MemoryExample[],
  groups: readonly GroupSnapshot[],
  sighting: Sighting,
  now: number = Date.now(),
): MemoryExample[] {
  const seen = groups.filter(group => group.name && group.tabs.length);
  const seenIds = new Set(seen.map(group => group.groupId));
  const byId = new Map(examples.map(example => [example.groupId, example]));
  return [
    ...seen.map(group => toExample(byId.get(group.groupId), group, sighting, now)),
    ...examples.filter(example => !seenIds.has(example.groupId)),
  ]
    .sort((a, b) => b.at - a.at)
    .slice(0, MEMORY_MAX_EXAMPLES);
}
