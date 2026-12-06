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
    memory: [{ name: "PROJ-101", hosts: ["github.com"], examples: ["x"] }],
  });
  assert.ok(system.startsWith("Group by ticket."));
  assert.ok(system.includes("pastGroups"));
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

test("rememberGroups counts hosts, keeps recent examples and does not mutate its input", () => {
  const before = { version: 1, groups: { Lisbon: { hosts: { "kayak.com": 1 }, examples: ["old"], lastUsed: 1 } } };
  const after = core.rememberGroups(before, [{ name: "Lisbon", tabs: [TABS[2], TABS[3], TABS[4]] }], 50);
  assert.deepEqual(after.groups.Lisbon, {
    hosts: { "kayak.com": 2, "booking.com": 1 },
    examples: ["New Tab", "Hotels in Lisbon", "Lisbon flights", "old"],
    lastUsed: 50,
  });
  assert.deepEqual(before.groups.Lisbon.hosts, { "kayak.com": 1 });
});

test("rememberGroups keeps only the most recently used groups", () => {
  let memory;
  for (let i = 0; i < 45; i++) {
    memory = core.rememberGroups(memory, [{ name: `g${i}`, tabs: [TABS[2]] }], i);
  }
  const names = Object.keys(memory.groups);
  assert.equal(names.length, 40);
  assert.ok(names.includes("g44"));
  assert.ok(!names.includes("g4"));
});

test("memoryForPrompt lists recent groups first with their top hosts", () => {
  const memory = {
    groups: {
      old: { hosts: { "a.com": 1 }, examples: ["a"], lastUsed: 1 },
      fresh: { hosts: { "b.com": 1, "c.com": 5 }, examples: ["b"], lastUsed: 9 },
    },
  };
  assert.deepEqual(core.memoryForPrompt(memory, 1), [{ name: "fresh", hosts: ["c.com", "b.com"], examples: ["b"] }]);
  assert.deepEqual(core.memoryForPrompt(undefined), []);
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
