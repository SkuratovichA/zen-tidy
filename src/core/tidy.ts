import { P, match } from "ts-pattern";
import { rememberExamples } from "./memory.ts";
import { describePlanProblem, parsePlan } from "./plan.ts";
import type { PlanProblem } from "./plan.ts";
import { buildMessages, examplesForPrompt } from "./prompt.ts";
import { ask, describeAskFailure, resolveProvider } from "./provider.ts";
import type { AskFailure, Send } from "./provider.ts";
import { shareTab } from "./share.ts";
import { detailOf, tryCatch } from "./domain.ts";
import type { GroupSnapshot, Memory, Result, Settings, TabFacts, UrlMode } from "./domain.ts";

/** A loose tab, with whatever the browser needs to find it again. */
export interface LooseTab<Handle> extends TabFacts {
  readonly handle: Handle;
}

export interface LiveGroup {
  readonly groupId: string;
  readonly name: string;
  readonly tabs: readonly TabFacts[];
}

export type { SendProblem } from "./provider.ts";

/** Everything a tidy needs from the outside world. The browser implements it; the tests fake it. */
export interface TidyPorts<Handle> {
  settings(): Settings;
  spaceId(): string;
  /** The tabs to sort: the loose tabs of the space, or the selected ones among them. */
  looseTabs(): readonly LooseTab<Handle>[];
  /** Plain tab groups of the space, not folders. */
  groups(): readonly LiveGroup[];
  /** Moves tabs into a group and says how many it moved. */
  addToGroup(groupId: string, tabs: readonly Handle[]): number;
  /** Makes a group and says which one and how many tabs it took, or null when fewer than two tabs were still loose. */
  createGroup(name: string, tabs: readonly Handle[]): { readonly groupId: string; readonly moved: number } | null;
  readMemory(): Promise<Memory>;
  writeMemory(memory: Memory): Promise<void>;
  send: Send;
  /** Called with the tabs that are about to be sent, and again with none when the tidy ends. */
  sorting(tabs: readonly Handle[]): void;
  now(): number;
}

export type TidyFailure =
  | AskFailure
  | { readonly kind: "plan"; readonly problem: PlanProblem }
  | { readonly kind: "unexpected"; readonly detail: string };

export type TidyOutcome =
  | { readonly kind: "nothing-to-do" }
  | { readonly kind: "tidied"; readonly grouped: number; readonly groups: number }
  | { readonly kind: "failed"; readonly failure: TidyFailure };

export const describeFailure = (failure: TidyFailure): string =>
  match(failure)
    .with({ kind: P.union("settings", "send", "reply") }, describeAskFailure)
    .with({ kind: "plan" }, ({ problem }) => describePlanProblem(problem))
    .with({ kind: "unexpected" }, ({ detail }) => `Something went wrong: ${detail}`)
    .exhaustive();

const failed = (failure: TidyFailure): TidyOutcome => ({ kind: "failed", failure });

const snapshot = (group: LiveGroup, urlMode: UrlMode): GroupSnapshot => ({
  groupId: group.groupId,
  name: group.name,
  tabs: group.tabs.map(tab => shareTab(tab, urlMode)),
});

/** One press of the button: look, ask, apply, remember. */
export async function tidy<Handle>(ports: TidyPorts<Handle>): Promise<TidyOutcome> {
  const tabs = ports.looseTabs();
  if (tabs.length < 2) return { kind: "nothing-to-do" };

  const settings = ports.settings();
  const provider = resolveProvider(settings);
  if (!provider.ok) return failed({ kind: "settings", problem: provider.problem });

  // The groups as they stand now are where the user's own renames and drags since the last tidy show up.
  const groups = ports.groups();
  const space = ports.spaceId();
  const memory = settings.useMemory ? await ports.readMemory() : null;
  const observed = memory
    ? rememberExamples(memory.spaces[space]?.examples ?? [], groups.map(group => snapshot(group, settings.urlMode)), "observed", ports.now())
    : [];

  ports.sorting(tabs.map(tab => tab.handle));
  const outcome = await tryCatch(async (): Promise<TidyOutcome> => {
    const existingGroupNames = groups.map(group => group.name).filter(Boolean);
    const reply = await ask(
      settings,
      buildMessages({
        prompt: settings.prompt,
        tabs: tabs.map(tab => shareTab(tab, settings.urlMode)),
        existingGroups: existingGroupNames,
        pastGroups: examplesForPrompt(observed),
      }),
      ports.send,
    );
    if (!reply.ok) return failed(reply.problem);
    const plan = parsePlan(reply.value, { tabCount: tabs.length, existingGroupNames });
    if (!plan.ok) return failed({ kind: "plan", problem: plan.problem });

    const touched = new Map<string, number>();
    for (const planned of plan.value) {
      const handles = planned.tabIds.flatMap(id => tabs[id]?.handle ?? []);
      const existing = groups.find(group => group.name === planned.name);
      const applied = existing
        ? { groupId: existing.groupId, moved: ports.addToGroup(existing.groupId, handles) }
        : ports.createGroup(planned.name, handles);
      if (applied?.moved) touched.set(applied.groupId, (touched.get(applied.groupId) ?? 0) + applied.moved);
    }

    if (memory) {
      const made = ports.groups().filter(group => touched.has(group.groupId));
      const examples = rememberExamples(observed, made.map(group => snapshot(group, settings.urlMode)), "applied", ports.now());
      await ports.writeMemory({ version: 2, spaces: { ...memory.spaces, [space]: { examples } } });
    }
    const grouped = [...touched.values()].reduce((sum, moved) => sum + moved, 0);
    return grouped ? { kind: "tidied", grouped, groups: touched.size } : { kind: "nothing-to-do" };
  });
  ports.sorting([]);
  return outcome.ok ? outcome.value : failed({ kind: "unexpected", detail: detailOf(outcome.problem) });
}
