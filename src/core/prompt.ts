import type { MemoryExample, SharedTab } from "./domain.ts";

export const DEFAULT_PROMPT = [
  "Group browser tabs the way their owner thinks about the work, not by website.",
  "Tabs about one Jira ticket, one GitHub pull request or issue, one document, one trip,",
  "one purchase or one research question belong together, even across different sites.",
  "Name a group after its subject in 1 to 4 words; put a ticket key or PR number first when there is one.",
  "Prefer an existing group when a tab fits it. A group needs at least two tabs.",
].join(" ");

const MEMORY_RULES =
  "pastGroups shows how this person's tabs were grouped before: follow the same habits and reuse a past name when the subject is the same. A group marked correctedByUser was renamed or rearranged by hand after an earlier tidy, so it outweighs everything else.";

// What holds under any prompt, the person's own included: their words say how to group, not what to do with the rest.
const OUTPUT_RULES = [
  "Leave a tab out when nothing fits. Never make a catch-all group such as misc or other.",
  "Reply with JSON only, no prose and no code fence, in this shape:",
  '{"groups":[{"name":"<group name>","tabs":[<tab id>, ...]}]}',
  "Use each tab id at most once. To add tabs to an existing group, reuse its exact name.",
].join("\n");

export interface Messages {
  readonly system: string;
  readonly user: string;
}

/** A remembered group as the model sees it. */
export interface PastGroup {
  readonly name: string;
  readonly tabs: readonly SharedTab[];
  readonly correctedByUser?: true;
}

export const examplesForPrompt = (examples: readonly MemoryExample[]): PastGroup[] =>
  examples.map(({ name, tabs, corrected }) => (corrected ? { name, tabs, correctedByUser: true } : { name, tabs }));

export interface TidyRequest {
  /** The user's own instructions; blank falls back to DEFAULT_PROMPT. */
  readonly prompt: string;
  /** The tabs to sort; a tab's id is its position in this list. */
  readonly tabs: readonly SharedTab[];
  readonly existingGroups: readonly string[];
  readonly pastGroups: readonly PastGroup[];
}

/** The system and user texts of one tidy request. Empty sections are left out. */
export function buildMessages({ prompt, tabs, existingGroups, pastGroups }: TidyRequest): Messages {
  const system = [prompt.trim() || DEFAULT_PROMPT, pastGroups.length ? MEMORY_RULES : "", OUTPUT_RULES]
    .filter(Boolean)
    .join("\n\n");
  const user = JSON.stringify({
    tabs: tabs.map((tab, id) => ({ id, ...tab })),
    ...(existingGroups.length ? { existingGroups } : {}),
    ...(pastGroups.length ? { pastGroups } : {}),
  });
  return { system, user };
}
