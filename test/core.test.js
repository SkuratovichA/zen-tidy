const { test } = require("node:test");
const assert = require("node:assert/strict");
const core = require("../zen-tidy.uc.js");

const TABS = [
  { id: 0, title: "PROJ-142 Fix login redirect - Jira", url: "https://acme.atlassian.net/browse/PROJ-142?focusedId=9#c" },
  { id: 1, title: "Fix login redirect by me · Pull Request #88", url: "https://github.com/acme/app/pull/88/files?w=1" },
  { id: 2, title: "Lisbon flights", url: "https://www.kayak.com/flights/PRG-LIS" },
  { id: 3, title: "Hotels in Lisbon", url: "https://www.booking.com/city/pt/lisbon.html" },
  { id: 4, title: "New Tab", url: "about:newtab" },
];

test("shareableUrl never leaks a query or a fragment", () => {
  assert.equal(core.shareableUrl(TABS[0].url, "path"), "acme.atlassian.net/browse/PROJ-142");
  assert.equal(core.shareableUrl(TABS[1].url, "host"), "github.com");
  assert.equal(core.shareableUrl(TABS[1].url, "none"), "");
  assert.equal(core.shareableUrl("https://www.example.com/", "path"), "example.com");
  assert.equal(core.shareableUrl("about:newtab", "path"), "");
});

test("buildMessages carries the user's prompt, the tabs, existing groups and memory", () => {
  const { system, user } = core.buildMessages({
    prompt: "  Group by ticket.  ",
    tabs: TABS,
    existingGroups: ["Lisbon"],
    memory: [{ name: "PROJ-101", tabs: [{ title: "x" }], correctedByUser: true }],
  });
  assert.ok(system.startsWith("Group by ticket."));
  assert.ok(system.includes("pastGroups"));
  assert.ok(system.includes("correctedByUser"));
  assert.ok(system.includes('{"groups":'));
  const payload = JSON.parse(user);
  assert.deepEqual(payload.tabs[0], {
    id: 0,
    title: TABS[0].title,
    url: "acme.atlassian.net/browse/PROJ-142",
  });
  assert.deepEqual(payload.tabs[4], { id: 4, title: "New Tab" });
  assert.deepEqual(payload.existingGroups, ["Lisbon"]);
  assert.equal(payload.pastGroups[0].name, "PROJ-101");
  assert.ok(!user.includes("focusedId"));
});

test("buildMessages falls back to the built-in prompt and omits empty sections", () => {
  const { system, user } = core.buildMessages({ prompt: "", tabs: TABS.slice(0, 2) });
  assert.ok(system.startsWith(core.DEFAULT_PROMPT));
  assert.ok(!system.includes("pastGroups"));
  assert.deepEqual(Object.keys(JSON.parse(user)), ["tabs"]);
});

test("parsePlan reads JSON wrapped in prose and a code fence", () => {
  const reply = 'Sure!\n```json\n{"groups":[{"name":"PROJ-142 login","tabs":[0,1]},{"name":"Lisbon","tabs":[2,3]}]}\n```\nDone.';
  assert.deepEqual(core.parsePlan(reply, { tabIds: [0, 1, 2, 3, 4] }), [
    { name: "PROJ-142 login", existing: false, tabIds: [0, 1] },
    { name: "Lisbon", existing: false, tabIds: [2, 3] },
  ]);
});

test("parsePlan drops unknown ids, repeated ids and single-tab new groups", () => {
  const reply = JSON.stringify({
    groups: [
      { name: "A", tabs: [0, 1, 99, "2"] },
      { name: "B", tabs: [1, 2] },
      { name: "C", tabs: [3, 4] },
      { name: "", tabs: [3] },
      { name: "D" },
    ],
  });
  assert.deepEqual(core.parsePlan(reply, { tabIds: [0, 1, 2, 3, 4] }), [
    { name: "A", existing: false, tabIds: [0, 1] },
    { name: "C", existing: false, tabIds: [3, 4] },
  ]);
});

test("parsePlan lets one tab join an existing group and keeps the group's own spelling", () => {
  const reply = '[{"name":"lisbon","tabIds":[2]},{"name":"Lisbon ","tabIds":[3]}]';
  assert.deepEqual(core.parsePlan(reply, { tabIds: [2, 3], existingGroupNames: ["Lisbon"] }), [
    { name: "Lisbon", existing: true, tabIds: [2, 3] },
  ]);
});

test("parsePlan rejects a reply without JSON or without groups", () => {
  assert.throws(() => core.parsePlan("I cannot do that.", { tabIds: [0] }), /no JSON/);
  assert.throws(() => core.parsePlan('{"result":"ok"}', { tabIds: [0] }), /no "groups"/);
  assert.throws(() => core.parsePlan('{"groups":[{"name":"A"', { tabIds: [0] }), /unfinished/);
});

test("extractJson is not fooled by braces inside strings", () => {
  assert.deepEqual(core.extractJson('x {"groups":[{"name":"a } b \\" c","tabs":[1]}]} y'), {
    groups: [{ name: 'a } b " c', tabs: [1] }],
  });
});

const lisbon = { groupId: "g1", name: "Lisbon", tabs: [{ title: "Lisbon flights", url: "kayak.com/flights/PRG-LIS" }, { title: "Hotels in Lisbon", url: "booking.com/city/pt/lisbon.html" }] };

test("rememberExamples stores what a tidy made, newest first, without mutating its input", () => {
  const before = [{ groupId: "g0", name: "Old", tabs: [{ title: "a" }], corrected: false, at: 1 }];
  const after = core.rememberExamples(before, [lisbon], { now: 50 });
  assert.deepEqual(after, [{ ...lisbon, corrected: false, at: 50 }, before[0]]);
  assert.equal(before.length, 1);
});

test("rememberExamples leaves an untouched group alone when it is observed again", () => {
  const stored = core.rememberExamples([], [lisbon], { now: 50 });
  assert.deepEqual(core.rememberExamples(stored, [lisbon], { now: 90, observed: true }), stored);
  const shrunk = { ...lisbon, tabs: lisbon.tabs.slice(0, 1) };
  const [entry] = core.rememberExamples(stored, [shrunk], { now: 90, observed: true });
  assert.equal(entry.corrected, false, "a closed tab is not a correction");
  assert.equal(entry.tabs.length, 1);
});

test("rememberExamples marks a rename, a dragged-in tab and a hand-made group as corrections", () => {
  const stored = core.rememberExamples([], [lisbon], { now: 50 });
  const renamed = core.rememberExamples(stored, [{ ...lisbon, name: "Trip to Lisbon" }], { now: 90, observed: true });
  assert.deepEqual([renamed[0].name, renamed[0].corrected, renamed[0].at], ["Trip to Lisbon", true, 90]);
  const gained = core.rememberExamples(stored, [{ ...lisbon, tabs: [...lisbon.tabs, { title: "TAP check-in" }] }], { now: 90, observed: true });
  assert.equal(gained[0].corrected, true);
  const byHand = core.rememberExamples(stored, [{ groupId: "g9", name: "Taxes", tabs: [{ title: "Form" }] }], { now: 90, observed: true });
  assert.deepEqual(byHand.map(e => [e.name, e.corrected]), [["Taxes", true], ["Lisbon", false]]);
});

test("rememberExamples keeps a correction when a later tidy adds tabs to the group", () => {
  const corrected = core.rememberExamples([], [lisbon], { now: 50, observed: true });
  const [entry] = core.rememberExamples(corrected, [{ ...lisbon, tabs: [...lisbon.tabs, { title: "x" }] }], { now: 60 });
  assert.equal(entry.corrected, true);
  assert.equal(entry.tabs.length, 3);
});

test("rememberExamples keeps ten groups and six tabs of each, and a truncated group never looks corrected", () => {
  let examples = [];
  for (let i = 0; i < 14; i++) examples = core.rememberExamples(examples, [{ groupId: `g${i}`, name: `n${i}`, tabs: [{ title: "t" }] }], { now: i });
  assert.deepEqual(examples.map(e => e.name), ["n13", "n12", "n11", "n10", "n9", "n8", "n7", "n6", "n5", "n4"]);
  const big = { groupId: "big", name: "Big", tabs: Array.from({ length: 8 }, (_, i) => ({ title: `t${i}` })) };
  const stored = core.rememberExamples([], [big], { now: 1 });
  assert.equal(stored[0].tabs.length, 6);
  const reordered = { ...big, tabs: [...big.tabs].reverse() };
  assert.equal(core.rememberExamples(stored, [reordered], { now: 2, observed: true })[0].corrected, false);
});

test("examplesForPrompt sends names and tabs and flags the user's corrections", () => {
  const examples = [
    { groupId: "a", name: "A", tabs: [{ title: "x" }], corrected: true, at: 2 },
    { groupId: "b", name: "B", tabs: [{ title: "y", url: "b.com" }], corrected: false, at: 1 },
  ];
  assert.deepEqual(core.examplesForPrompt(examples), [
    { name: "A", tabs: [{ title: "x" }], correctedByUser: true },
    { name: "B", tabs: [{ title: "y", url: "b.com" }] },
  ]);
  assert.deepEqual(core.examplesForPrompt(undefined), []);
});

test("resolveProvider defaults to Claude Haiku and names what is missing", () => {
  assert.deepEqual(core.resolveProvider({ provider: "claude", apiKey: " k ", effort: "low" }), {
    kind: "anthropic",
    baseUrl: "https://api.anthropic.com/v1",
    model: "claude-haiku-5-5",
    apiKey: "k",
    effort: "low",
  });
  assert.throws(() => core.resolveProvider({ provider: "claude" }), /API key/);
  assert.throws(() => core.resolveProvider({ provider: "openai", apiKey: "k" }), /model/);
  assert.throws(() => core.resolveProvider({ provider: "custom", model: "m" }), /API address/);
  const local = core.resolveProvider({ provider: "custom", model: "m", baseUrl: "http://localhost:11434/v1/" });
  assert.equal(local.baseUrl, "http://localhost:11434/v1");
  assert.equal(local.apiKey, "");
});

test("resolveProvider knows OpenRouter's address and its name for Haiku", () => {
  const resolved = core.resolveProvider({ provider: "openrouter", apiKey: "k", effort: "low" });
  assert.equal(resolved.baseUrl, "https://openrouter.ai/api/v1");
  assert.equal(resolved.model, "anthropic/claude-haiku-5.5");
  const { url, body } = core.buildRequest(resolved, { system: "S", user: "U" });
  assert.equal(url, "https://openrouter.ai/api/v1/chat/completions");
  assert.equal(body.reasoning_effort, "low");
});

test("buildRequest speaks Anthropic Messages to Claude", () => {
  const resolved = core.resolveProvider({ provider: "claude", apiKey: "k", effort: "low" });
  const { url, headers, body } = core.buildRequest(resolved, { system: "S", user: "U" });
  assert.equal(url, "https://api.anthropic.com/v1/messages");
  assert.equal(headers["x-api-key"], "k");
  assert.ok(headers["anthropic-version"]);
  assert.equal(headers.authorization, undefined);
  assert.deepEqual(body, {
    model: "claude-haiku-5-5",
    max_tokens: 4096,
    system: "S",
    messages: [{ role: "user", content: "U" }],
    output_config: { effort: "low" },
  });
});

test("buildRequest speaks chat completions to everything else", () => {
  const resolved = core.resolveProvider({ provider: "openai", apiKey: "k", model: "gpt-x" });
  const { url, headers, body } = core.buildRequest(resolved, { system: "S", user: "U" });
  assert.equal(url, "https://api.openai.com/v1/chat/completions");
  assert.equal(headers.authorization, "Bearer k");
  assert.deepEqual(body, {
    model: "gpt-x",
    messages: [
      { role: "system", content: "S" },
      { role: "user", content: "U" },
    ],
  });
  const keyless = core.resolveProvider({ provider: "custom", model: "m", baseUrl: "http://localhost:1/v1" });
  assert.equal(core.buildRequest(keyless, { system: "S", user: "U" }).headers.authorization, undefined);
});

test("extractReplyText reads both reply formats and reports an empty or refused one", () => {
  const anthropic = { content: [{ type: "thinking", thinking: "" }, { type: "text", text: "A" }, { type: "text", text: "B" }] };
  assert.equal(core.extractReplyText("anthropic", anthropic), "AB");
  assert.equal(core.extractReplyText("openai", { choices: [{ message: { content: "C" } }] }), "C");
  assert.throws(() => core.extractReplyText("anthropic", { stop_reason: "refusal", content: [] }), /declined/);
  assert.throws(() => core.extractReplyText("openai", { choices: [] }), /no text/);
});
