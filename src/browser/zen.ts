import { EMPTY_MEMORY, detailOf, fail, isRecord, ok, tryCatch } from "../core/domain.ts";
import type { Memory } from "../core/domain.ts";
import { readSettings } from "../core/settings.ts";
import type { PrefReader } from "../core/settings.ts";
import type { LooseTab, TidyPorts } from "../core/tidy.ts";

// Zen's sidebar, preferences and profile folder behind the ports a tidy needs.

const MEMORY_FILE = "zen-tidy-memory.json";
export const SORTING_ATTRIBUTE = "zen-tidy-sorting";

const memoryPath = (): string => PathUtils.join(PathUtils.profileDir, MEMORY_FILE);

const isMemory = (value: unknown): value is Memory => isRecord(value) && value.version === 2 && isRecord(value.spaces);

export async function readMemory(): Promise<Memory> {
  const stored = await tryCatch(() => IOUtils.readJSON(memoryPath()));
  return stored.ok && isMemory(stored.value) ? stored.value : EMPTY_MEMORY;
}

/** Forgets one space, or everything when no space is named. */
export async function clearMemory(spaceId?: string): Promise<void> {
  if (!spaceId) return IOUtils.remove(memoryPath(), { ignoreAbsent: true });
  const { [spaceId]: _forgotten, ...spaces } = (await readMemory()).spaces;
  await IOUtils.writeJSON(memoryPath(), { version: 2, spaces });
}

export const prefs: PrefReader = {
  string: (pref, fallback) =>
    Services.prefs.getPrefType(pref) === Services.prefs.PREF_STRING ? Services.prefs.getStringPref(pref, fallback) : fallback,
  boolean: (pref, fallback) =>
    Services.prefs.getPrefType(pref) === Services.prefs.PREF_BOOL ? Services.prefs.getBoolPref(pref, fallback) : fallback,
};

const activeSpace = (): string => gZenWorkspaces?.activeWorkspace || "default";

const inActiveSpace = (tab: ZenTab): boolean => {
  const own = tab.getAttribute("zen-workspace-id");
  return !gZenWorkspaces?.activeWorkspace || !own || own === gZenWorkspaces.activeWorkspace;
};

const isLoose = (tab: ZenTab): boolean =>
  tab.isConnected &&
  !tab.pinned &&
  !tab.closing &&
  !tab.group &&
  !tab.hasAttribute("zen-essential") &&
  !tab.hasAttribute("zen-glance-tab") &&
  !tab.hasAttribute("zen-empty-tab") &&
  inActiveSpace(tab);

const facts = (tab: ZenTab) => ({ title: tab.label, url: tab.linkedBrowser?.currentURI?.spec ?? "" });

/** Tab groups (not Zen folders) among the unpinned tabs of the active space. */
const plainGroups = (): ZenTabGroup[] =>
  (gBrowser.tabGroups ?? []).filter(
    group =>
      !group.isZenFolder && !group.pinned && group.tabs.length > 0 && group.tabs.every(tab => !tab.pinned && inActiveSpace(tab)),
  );

/** With several tabs selected, only those are sorted; otherwise every loose tab of the space. */
function looseTabs(): LooseTab<ZenTab>[] {
  const selected = gBrowser.selectedTabs.length > 1 ? new Set(gBrowser.selectedTabs) : null;
  return gBrowser.tabs
    .filter(tab => isLoose(tab) && (!selected || selected.has(tab)))
    .map(tab => ({ ...facts(tab), handle: tab }));
}

export const zenPorts: TidyPorts<ZenTab> = {
  settings: () => readSettings(prefs),
  spaceId: activeSpace,
  looseTabs,
  groups: () => plainGroups().map(group => ({ groupId: group.id, name: group.label, tabs: group.tabs.map(facts) })),

  addToGroup(groupId, tabs) {
    const group = plainGroups().find(each => each.id === groupId);
    const members = tabs.filter(isLoose);
    if (!group || !members.length) return 0;
    group.addTabs(members);
    return members.length;
  },

  createGroup(name, tabs) {
    const members = tabs.filter(isLoose);
    const first = members[0];
    if (!first || members.length < 2) return null;
    const group = gBrowser.addTabGroup(members, { label: name, insertBefore: first });
    return group ? { groupId: group.id, moved: members.length } : null;
  },

  readMemory,
  writeMemory: async memory => {
    await IOUtils.writeJSON(memoryPath(), memory);
  },

  async send({ url, headers, body }) {
    const unreachable = (thrown: unknown) => fail({ kind: "network" as const, detail: detailOf(thrown) });
    const response = await tryCatch(() =>
      fetch(url, {
        headers,
        credentials: "omit",
        signal: AbortSignal.timeout(60_000),
        ...(body ? { method: "POST", body: JSON.stringify(body) } : {}),
      }),
    );
    if (!response.ok) return unreachable(response.problem);
    const text = await tryCatch(() => response.value.text());
    if (!text.ok) return unreachable(text.problem);
    if (!response.value.ok) return fail({ kind: "http", status: response.value.status, detail: text.value.slice(0, 300) });
    const parsed = tryCatch<unknown>(() => JSON.parse(text.value));
    return parsed.ok ? ok(parsed.value) : unreachable(parsed.problem);
  },

  sorting(tabs) {
    for (const tab of document.querySelectorAll(`[${SORTING_ATTRIBUTE}]`)) tab.removeAttribute(SORTING_ATTRIBUTE);
    tabs.forEach((tab, index) => {
      tab.setAttribute(SORTING_ATTRIBUTE, "");
      tab.style.setProperty("--zen-tidy-delay", `${(index % 8) * 90}ms`);
    });
  },

  now: () => Date.now(),
};
