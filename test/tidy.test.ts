import assert from "node:assert/strict";
import { test } from "node:test";
import { EMPTY_MEMORY, fail, ok } from "../src/core/domain.ts";
import type { Memory, Result, Settings, TabFacts } from "../src/core/domain.ts";
import type { HttpRequest } from "../src/core/provider.ts";
import { describeFailure, tidy } from "../src/core/tidy.ts";
import type { LiveGroup, SendProblem, TidyPorts } from "../src/core/tidy.ts";

const SETTINGS: Settings = { provider: "claude", apiKey: "k", model: "", effort: "low", baseUrl: "", prompt: "", urlMode: "path", useMemory: true };

const tab = (title: string): TabFacts => ({ title, url: `https://example.com/${encodeURIComponent(title)}?secret=1` });

interface World {
  loose: TabFacts[];
  groups: (LiveGroup & { tabs: TabFacts[] })[];
  memory: Memory;
  requests: HttpRequest[];
  settings: Settings;
  reply: (request: HttpRequest) => Result<unknown, SendProblem>;
}

/** A sidebar in memory: tabs are their own handles. */
function world(overrides: Partial<World> = {}): { state: World; ports: TidyPorts<TabFacts> } {
  const state: World = { loose: [], groups: [], memory: EMPTY_MEMORY, requests: [], settings: SETTINGS, reply: () => ok({}), ...overrides };
  const take = (tabs: readonly TabFacts[]) => {
    const moved = tabs.filter(each => state.loose.includes(each));
    state.loose = state.loose.filter(each => !moved.includes(each));
    return moved;
  };
  const ports: TidyPorts<TabFacts> = {
    settings: () => state.settings,
    spaceId: () => "space-1",
    looseTabs: () => state.loose.map(each => ({ ...each, handle: each })),
    groups: () => state.groups,
    addToGroup(groupId, tabs) {
      const moved = take(tabs);
      state.groups.find(group => group.groupId === groupId)?.tabs.push(...moved);
      return moved.length;
    },
    createGroup(name, tabs) {
      const moved = take(tabs);
      if (!moved.length) return null;
      const groupId = `g${state.groups.length + 1}`;
      state.groups.push({ groupId, name, tabs: moved });
      return { groupId, moved: moved.length };
    },
    readMemory: async () => state.memory,
    writeMemory: async memory => {
      state.memory = memory;
    },
    send: async request => {
      state.requests.push(request);
      return state.reply(request);
    },
    now: () => 100 + state.requests.length,
  };
  return { state, ports };
}

const claudeSays = (groups: unknown) => () => ok({ content: [{ type: "text", text: JSON.stringify({ groups }) }] });

test("tidy sorts loose tabs into new groups, remembers them and reports what it did", async () => {
  const loose = [tab("PROJ-1 Jira"), tab("PROJ-1 PR"), tab("Lisbon flights"), tab("Lisbon hotels"), tab("Gmail")];
  const { state, ports } = world({ loose, reply: claudeSays([{ name: "PROJ-1", tabs: [0, 1] }, { name: "Lisbon", tabs: [2, 3] }]) });

  assert.deepEqual(await tidy(ports), { kind: "tidied", grouped: 4, groups: 2 });
  assert.deepEqual(state.loose.map(each => each.title), ["Gmail"]);
  assert.deepEqual(state.groups.map(group => [group.name, group.tabs.length]), [["PROJ-1", 2], ["Lisbon", 2]]);
  assert.deepEqual(state.memory.spaces["space-1"]?.examples.map(example => [example.name, example.corrected]), [["PROJ-1", false], ["Lisbon", false]]);
  assert.ok(!JSON.stringify(state.requests[0]?.body).includes("secret"), "query strings never leave the browser");
});

test("tidy shows the model the user's corrections and adds tabs to the corrected group", async () => {
  const first = world({ loose: [tab("Lisbon flights"), tab("Lisbon hotels")], reply: claudeSays([{ name: "Lisbon", tabs: [0, 1] }]) });
  await tidy(first.ports);

  // The user renames the group, then opens two more tabs.
  const renamed = first.state.groups.map(group => ({ ...group, name: "Trip to Lisbon" }));
  const second = world({ ...first.state, groups: renamed, loose: [tab("TAP check-in"), tab("Metro map")], requests: [], reply: claudeSays([{ name: "trip to lisbon", tabs: [0, 1] }]) });

  assert.deepEqual(await tidy(second.ports), { kind: "tidied", grouped: 2, groups: 1 });
  const body = second.state.requests[0]?.body;
  const user = Array.isArray(body?.messages) ? JSON.parse(body.messages[0].content) : null;
  assert.deepEqual(user.existingGroups, ["Trip to Lisbon"]);
  assert.deepEqual(user.pastGroups.map((group: { name: string; correctedByUser?: true }) => [group.name, group.correctedByUser]), [["Trip to Lisbon", true]]);
  assert.equal(second.state.groups[0]?.tabs.length, 4);
  assert.deepEqual(second.state.memory.spaces["space-1"]?.examples.map(example => [example.name, example.corrected, example.tabs.length]), [["Trip to Lisbon", true, 4]]);
});

test("tidy gives a subject with one tab its own group when the model asks for one", async () => {
  const loose = [tab("PROJ-1 PR"), tab("PROJ-2 PR"), tab("Gmail")];
  const { state, ports } = world({ loose, reply: claudeSays([{ name: "PROJ-1", tabs: [0] }, { name: "PROJ-2", tabs: [1] }]) });
  assert.deepEqual(await tidy(ports), { kind: "tidied", grouped: 2, groups: 2 });
  assert.deepEqual(state.groups.map(group => [group.name, group.tabs.length]), [["PROJ-1", 1], ["PROJ-2", 1]]);
  assert.deepEqual(state.loose.map(each => each.title), ["Gmail"]);

  const lonely = world({ loose: [tab("PROJ-3 PR")], reply: claudeSays([{ name: "PROJ-3", tabs: [0] }]) });
  assert.deepEqual(await tidy(lonely.ports), { kind: "tidied", grouped: 1, groups: 1 }, "a single loose tab is asked about too");
});

test("tidy does nothing with no loose tab or an empty plan, and asks nobody when it can tell early", async () => {
  const empty = world({ loose: [] });
  assert.deepEqual(await tidy(empty.ports), { kind: "nothing-to-do" });
  assert.equal(empty.state.requests.length, 0);

  const unrelated = world({ loose: [tab("a"), tab("b")], reply: claudeSays([]) });
  assert.deepEqual(await tidy(unrelated.ports), { kind: "nothing-to-do" });
  assert.equal(unrelated.state.loose.length, 2);
});

test("tidy leaves memory alone when it is switched off", async () => {
  const { state, ports } = world({ loose: [tab("a"), tab("b")], settings: { ...SETTINGS, useMemory: false }, reply: claudeSays([{ name: "A", tabs: [0, 1] }]) });
  assert.deepEqual(await tidy(ports), { kind: "tidied", grouped: 2, groups: 1 });
  assert.equal(state.memory, EMPTY_MEMORY);
});

test("tidy names every way it can fail and touches no tab", async () => {
  const loose = [tab("a"), tab("b")];
  const cases: [Partial<World>, string][] = [
    [{ settings: { ...SETTINGS, apiKey: "" } }, "Paste your API key in Zen Tidy's settings."],
    [{ reply: () => fail({ kind: "http", status: 401, detail: "bad key" }) }, "The provider rejected the API key. (401: bad key)"],
    [{ reply: () => fail({ kind: "network", detail: "offline" }) }, "The provider could not be reached: offline"],
    [{ reply: () => ok({ stop_reason: "refusal", content: [] }) }, "The model declined the request."],
    [{ reply: () => ok({ content: [{ type: "text", text: "no idea" }] }) }, "The model's reply holds no JSON."],
  ];
  for (const [overrides, message] of cases) {
    const { state, ports } = world({ loose: [...loose], ...overrides });
    const outcome = await tidy(ports);
    assert.equal(outcome.kind, "failed");
    if (outcome.kind === "failed") assert.equal(describeFailure(outcome.failure), message);
    assert.equal(state.loose.length, 2);
  }
});

test("tidy turns a crash inside the browser into a failure it can describe", async () => {
  const { ports } = world({ loose: [tab("a"), tab("b")], reply: claudeSays([{ name: "A", tabs: [0, 1] }]) });
  const outcome = await tidy({
    ...ports,
    createGroup: () => {
      throw new Error("the sidebar is gone");
    },
  });
  assert.deepEqual(outcome, { kind: "failed", failure: { kind: "unexpected", detail: "the sidebar is gone" } });
  assert.equal(describeFailure({ kind: "unexpected", detail: "the sidebar is gone" }), "Something went wrong: the sidebar is gone");
});
