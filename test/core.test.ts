import assert from "node:assert/strict";
import { test } from "node:test";
import { detailOf, tryCatch } from "../src/core/domain.ts";
import type { MemoryExample } from "../src/core/domain.ts";
import { rememberExamples } from "../src/core/memory.ts";
import { extractJson, parsePlan } from "../src/core/plan.ts";
import { DEFAULT_PROMPT, buildMessages, examplesForPrompt } from "../src/core/prompt.ts";
import { buildModelsRequest, buildRequest, checkConnection, describeAskFailure, describeSendProblem, extractModels, extractReplyText, listModels, resolveEndpoint, resolveProvider } from "../src/core/provider.ts";
import type { HttpRequest, Send } from "../src/core/provider.ts";
import { SETTINGS, acceptsValue, readSettings, specOf } from "../src/core/settings.ts";
import { shareTab, shareableUrl } from "../src/core/share.ts";

const TABS = [
  { title: "PROJ-142 Fix login redirect - Jira", url: "https://acme.atlassian.net/browse/PROJ-142?focusedId=9#c" },
  { title: "Fix login redirect by me · Pull Request #88", url: "https://github.com/acme/app/pull/88/files?w=1" },
  { title: "New Tab", url: "about:newtab" },
];

const blank = { provider: "claude", apiKey: "", model: "", baseUrl: "", effort: "low" } as const;

test("shareableUrl never leaks a query or a fragment", () => {
  assert.equal(shareableUrl(TABS[0]!.url, "path"), "acme.atlassian.net/browse/PROJ-142");
  assert.equal(shareableUrl(TABS[1]!.url, "host"), "github.com");
  assert.equal(shareableUrl(TABS[1]!.url, "none"), "");
  assert.equal(shareableUrl("https://www.example.com/", "path"), "example.com");
  assert.equal(shareableUrl("about:newtab", "path"), "");
  assert.deepEqual(shareTab(TABS[2]!, "path"), { title: "New Tab" });
});

test("buildMessages carries the user's prompt, numbered tabs, existing groups and memory", () => {
  const { system, user } = buildMessages({
    prompt: "  Group by ticket.  ",
    tabs: TABS.map(tab => shareTab(tab, "path")),
    existingGroups: ["Lisbon"],
    pastGroups: [{ name: "PROJ-101", tabs: [{ title: "x" }], correctedByUser: true }],
  });
  assert.ok(system.startsWith("Group by ticket."));
  assert.ok(system.includes("correctedByUser"));
  assert.ok(system.includes('{"groups":'));
  assert.deepEqual(JSON.parse(user), {
    tabs: [
      { id: 0, title: TABS[0]!.title, url: "acme.atlassian.net/browse/PROJ-142" },
      { id: 1, title: TABS[1]!.title, url: "github.com/acme/app/pull/88/files" },
      { id: 2, title: "New Tab" },
    ],
    existingGroups: ["Lisbon"],
    pastGroups: [{ name: "PROJ-101", tabs: [{ title: "x" }], correctedByUser: true }],
  });
});

test("buildMessages falls back to the built-in prompt and omits empty sections", () => {
  const { system, user } = buildMessages({ prompt: "", tabs: [{ title: "a" }], existingGroups: [], pastGroups: [] });
  assert.ok(system.startsWith(DEFAULT_PROMPT));
  assert.ok(!system.includes("pastGroups"));
  assert.deepEqual(Object.keys(JSON.parse(user)), ["tabs"]);
});

test("buildMessages tells the model to leave a tab out and to make no catch-all group, whatever the prompt says", () => {
  const RULE = "Leave a tab out when nothing fits. Never make a catch-all group such as misc or other.";
  for (const prompt of ["Group by Jira ticket.", ""]) {
    const { system } = buildMessages({ prompt, tabs: [{ title: "a" }], existingGroups: [], pastGroups: [] });
    assert.equal(system.split(RULE).length, 2, `once under the prompt "${prompt}"`);
    assert.equal(system.split("Leave a tab out").length, 2, "and the built-in prompt does not say it a second time");
  }
});

const plan = (text: string, tabCount: number, existingGroupNames: string[] = []) => parsePlan(text, { tabCount, existingGroupNames });

test("parsePlan reads JSON wrapped in prose and a code fence", () => {
  const reply = 'Sure!\n```json\n{"groups":[{"name":"PROJ-142 login","tabs":[0,1]},{"name":"Lisbon","tabs":[2,3]}]}\n```\nDone.';
  assert.deepEqual(plan(reply, 5), {
    ok: true,
    value: [
      { name: "PROJ-142 login", tabIds: [0, 1] },
      { name: "Lisbon", tabIds: [2, 3] },
    ],
  });
});

test("parsePlan drops unknown ids, repeated ids, non-numbers and a group left with no tab", () => {
  const reply = JSON.stringify({
    groups: [{ name: "A", tabs: [0, 1, 99, "2", 1.5, -1] }, { name: "B", tabs: [1] }, { name: "C", tabs: [3, 4] }, { name: "", tabs: [3] }, { name: "D" }, "junk"],
  });
  assert.deepEqual(plan(reply, 5), {
    ok: true,
    value: [
      { name: "A", tabIds: [0, 1] },
      { name: "C", tabIds: [3, 4] },
    ],
  });
});

test("parsePlan keeps a group of one tab: a ticket with a single tab is still a subject", () => {
  const reply = '{"groups":[{"name":"PROJ-142","tabs":[0]},{"name":"PROJ-150","tabs":[1]},{"name":"claude artifacts","tabs":[2]}]}';
  assert.deepEqual(plan(reply, 4), {
    ok: true,
    value: [
      { name: "PROJ-142", tabIds: [0] },
      { name: "PROJ-150", tabIds: [1] },
      { name: "claude artifacts", tabIds: [2] },
    ],
  });
});

test("parsePlan lets one tab join an existing group and keeps the group's own spelling", () => {
  const reply = '[{"name":"lisbon","tabIds":[0]},{"name":"Lisbon ","tabIds":[1]}]';
  assert.deepEqual(plan(reply, 2, ["Lisbon"]), { ok: true, value: [{ name: "Lisbon", tabIds: [0, 1] }] });
});

test("parsePlan names what is wrong with a reply", () => {
  assert.deepEqual(plan("I cannot do that.", 1), { ok: false, problem: "no-json" });
  assert.deepEqual(plan('{"result":"ok"}', 1), { ok: false, problem: "no-groups" });
  assert.deepEqual(plan('{"groups":[{"name":"A"', 1), { ok: false, problem: "unfinished-json" });
});

test("extractJson is not fooled by braces inside strings", () => {
  assert.deepEqual(extractJson('x {"groups":[{"name":"a } b \\" c","tabs":[1]}]} y'), {
    ok: true,
    value: { groups: [{ name: 'a } b " c', tabs: [1] }] },
  });
});

const lisbon = {
  groupId: "g1",
  name: "Lisbon",
  tabs: [{ title: "Lisbon flights", url: "kayak.com/flights/PRG-LIS" }, { title: "Hotels in Lisbon", url: "booking.com/city/pt/lisbon.html" }],
};

test("rememberExamples stores what a tidy made, newest first, without mutating its input", () => {
  const before: MemoryExample[] = [{ groupId: "g0", name: "Old", tabs: [{ title: "a" }], corrected: false, at: 1 }];
  const after = rememberExamples(before, [lisbon], "applied", 50);
  assert.deepEqual(after, [{ ...lisbon, corrected: false, at: 50 }, before[0]]);
  assert.equal(before.length, 1);
});

test("rememberExamples leaves an untouched group alone, and a closed tab is not a correction", () => {
  const stored = rememberExamples([], [lisbon], "applied", 50);
  assert.deepEqual(rememberExamples(stored, [lisbon], "observed", 90), stored);
  const [entry] = rememberExamples(stored, [{ ...lisbon, tabs: lisbon.tabs.slice(0, 1) }], "observed", 90);
  assert.equal(entry?.corrected, false);
  assert.equal(entry?.tabs.length, 1);
});

test("rememberExamples marks a rename, a dragged-in tab and a hand-made group as corrections", () => {
  const stored = rememberExamples([], [lisbon], "applied", 50);
  const [renamed] = rememberExamples(stored, [{ ...lisbon, name: "Trip to Lisbon" }], "observed", 90);
  assert.deepEqual([renamed?.name, renamed?.corrected, renamed?.at], ["Trip to Lisbon", true, 90]);
  const [gained] = rememberExamples(stored, [{ ...lisbon, tabs: [...lisbon.tabs, { title: "TAP check-in" }] }], "observed", 90);
  assert.equal(gained?.corrected, true);
  const byHand = rememberExamples(stored, [{ groupId: "g9", name: "Taxes", tabs: [{ title: "Form" }] }], "observed", 90);
  assert.deepEqual(byHand.map(example => [example.name, example.corrected]), [["Taxes", true], ["Lisbon", false]]);
});

test("rememberExamples keeps a correction when a later tidy adds tabs to the group", () => {
  const corrected = rememberExamples([], [lisbon], "observed", 50);
  const [entry] = rememberExamples(corrected, [{ ...lisbon, tabs: [...lisbon.tabs, { title: "x" }] }], "applied", 60);
  assert.equal(entry?.corrected, true);
  assert.equal(entry?.tabs.length, 3);
});

test("rememberExamples keeps ten groups and six tabs of each, and a truncated group never looks corrected", () => {
  let examples: MemoryExample[] = [];
  for (let i = 0; i < 14; i++) examples = rememberExamples(examples, [{ groupId: `g${i}`, name: `n${i}`, tabs: [{ title: "t" }] }], "applied", i);
  assert.deepEqual(examples.map(example => example.name), ["n13", "n12", "n11", "n10", "n9", "n8", "n7", "n6", "n5", "n4"]);
  const big = { groupId: "big", name: "Big", tabs: Array.from({ length: 8 }, (_, i) => ({ title: `t${i}` })) };
  const stored = rememberExamples([], [big], "applied", 1);
  assert.equal(stored[0]?.tabs.length, 6);
  assert.equal(rememberExamples(stored, [{ ...big, tabs: big.tabs.toReversed() }], "observed", 2)[0]?.corrected, false);
});

test("examplesForPrompt sends names and tabs and flags the user's corrections", () => {
  assert.deepEqual(
    examplesForPrompt([
      { groupId: "a", name: "A", tabs: [{ title: "x" }], corrected: true, at: 2 },
      { groupId: "b", name: "B", tabs: [{ title: "y", url: "b.com" }], corrected: false, at: 1 },
    ]),
    [{ name: "A", tabs: [{ title: "x" }], correctedByUser: true }, { name: "B", tabs: [{ title: "y", url: "b.com" }] }],
  );
});

test("resolveProvider defaults to Claude Haiku and names what is missing", () => {
  assert.deepEqual(resolveProvider({ ...blank, apiKey: " k " }), {
    ok: true,
    value: { wire: "anthropic", baseUrl: "https://api.anthropic.com/v1", model: "claude-haiku-5-5", apiKey: "k", effort: "low" },
  });
  assert.deepEqual(resolveProvider(blank), { ok: false, problem: "missing-key" });
  assert.deepEqual(resolveProvider({ ...blank, provider: "openai", apiKey: "k" }), { ok: false, problem: "missing-model" });
  assert.deepEqual(resolveProvider({ ...blank, provider: "custom", model: "m" }), { ok: false, problem: "missing-address" });
  assert.deepEqual(resolveProvider({ ...blank, provider: "custom", model: "m", baseUrl: "http://localhost:11434/v1/" }), {
    ok: true,
    value: { wire: "openai", baseUrl: "http://localhost:11434/v1", model: "m", apiKey: "", effort: "low" },
  });
});

test("buildRequest speaks Anthropic Messages to Claude and chat completions to everything else", () => {
  const messages = { system: "S", user: "U" };
  const claude = resolveProvider({ ...blank, apiKey: "k" });
  assert.ok(claude.ok);
  assert.deepEqual(buildRequest(claude.value, messages), {
    url: "https://api.anthropic.com/v1/messages",
    headers: { "content-type": "application/json", "x-api-key": "k", "anthropic-version": "2026-10-21" },
    body: { model: "claude-haiku-5-5", max_tokens: 4096, system: "S", messages: [{ role: "user", content: "U" }], output_config: { effort: "low" } },
  });
  const openrouter = resolveProvider({ ...blank, provider: "openrouter", apiKey: "k" });
  assert.ok(openrouter.ok);
  assert.deepEqual(buildRequest(openrouter.value, messages), {
    url: "https://openrouter.ai/api/v1/chat/completions",
    headers: { "content-type": "application/json", authorization: "Bearer k" },
    body: { model: "anthropic/claude-haiku-5.5", messages: [{ role: "system", content: "S" }, { role: "user", content: "U" }], reasoning_effort: "low" },
  });
  const local = resolveProvider({ ...blank, provider: "custom", model: "m", baseUrl: "http://localhost:1/v1", effort: "" });
  assert.ok(local.ok);
  const request = buildRequest(local.value, messages);
  assert.deepEqual(Object.keys(request.headers), ["content-type"]);
  assert.ok(request.body && !("reasoning_effort" in request.body));
});

test("extractReplyText reads both reply formats and names an empty or refused one", () => {
  const anthropic = { content: [{ type: "thinking", thinking: "" }, { type: "text", text: "A" }, { type: "text", text: "B" }] };
  assert.deepEqual(extractReplyText("anthropic", anthropic), { ok: true, value: "AB" });
  assert.deepEqual(extractReplyText("openai", { choices: [{ message: { content: "C" } }] }), { ok: true, value: "C" });
  assert.deepEqual(extractReplyText("anthropic", { stop_reason: "refusal", content: [] }), { ok: false, problem: "refused" });
  assert.deepEqual(extractReplyText("openai", { choices: [] }), { ok: false, problem: "empty" });
  assert.deepEqual(extractReplyText("openai", "nonsense"), { ok: false, problem: "empty" });
});

test("readSettings falls back to defaults for missing and unknown values", () => {
  const stored: Record<string, string | boolean> = { "zen-tidy.provider": "nonsense", "zen-tidy.url_mode": "host", "zen-tidy.use_memory": false };
  const settings = readSettings({
    string: (pref, fallback) => (typeof stored[pref] === "string" ? stored[pref] : fallback),
    boolean: (pref, fallback) => (typeof stored[pref] === "boolean" ? stored[pref] : fallback),
  });
  assert.deepEqual(settings, { provider: "claude", apiKey: "", model: "", effort: "low", baseUrl: "", prompt: "", urlMode: "host", useMemory: false });
});

test("the settings table covers every setting once and guards what may be stored", () => {
  assert.deepEqual(SETTINGS.map(spec => spec.key).toSorted(), ["apiKey", "baseUrl", "effort", "model", "prompt", "provider", "urlMode", "useMemory"]);
  const provider = specOf("provider");
  const memory = specOf("useMemory");
  assert.ok(provider && memory);
  assert.equal(acceptsValue(provider, "openrouter"), true);
  assert.equal(acceptsValue(provider, "nonsense"), false);
  assert.equal(acceptsValue(provider, true), false);
  assert.equal(acceptsValue(memory, false), true);
  assert.equal(acceptsValue(memory, "yes"), false);
  assert.equal(specOf("nope"), undefined);
});

test("tryCatch hands back a value or what was thrown, for plain and async work alike", async () => {
  assert.deepEqual(tryCatch(() => 1), { ok: true, value: 1 });
  const boom = new Error("boom");
  assert.deepEqual(tryCatch(() => { throw boom; }), { ok: false, problem: boom });
  assert.deepEqual(await tryCatch(async () => 2), { ok: true, value: 2 });
  assert.deepEqual(await tryCatch(() => Promise.reject(boom)), { ok: false, problem: boom });
  assert.equal(detailOf(boom), "boom");
  assert.equal(detailOf("plain"), "plain");
  assert.equal(detailOf({ name: "TypeError", message: "from another global" }), "from another global");
});

test("extractJson takes the first span that parses and tells garbage from a cut-off reply", () => {
  assert.deepEqual(extractJson('[1,2] and {"a":1}'), { ok: true, value: [1, 2] });
  assert.deepEqual(extractJson("I like {braces} a lot"), { ok: false, problem: "no-json" });
  assert.deepEqual(extractJson('[{"name":"A"'), { ok: false, problem: "unfinished-json" });
});

test("tryCatch awaits a promise from another realm, which is not an instance of this Promise", async () => {
  const foreign = { then: (resolve: (value: number) => void) => resolve(3) };
  assert.deepEqual(await tryCatch(() => foreign), { ok: true, value: 3 });
});

test("buildModelsRequest asks each kind of provider for its models with the right signature and no body", () => {
  const claude = resolveEndpoint({ ...blank, apiKey: "k" });
  const openrouter = resolveEndpoint({ ...blank, provider: "openrouter", apiKey: "k" });
  const local = resolveEndpoint({ ...blank, provider: "custom", baseUrl: "http://localhost:1/v1/" });
  assert.ok(claude.ok && openrouter.ok && local.ok);
  assert.deepEqual(buildModelsRequest(claude.value), {
    url: "https://api.anthropic.com/v1/models?limit=1000",
    headers: { "x-api-key": "k", "anthropic-version": "2026-10-21" },
  });
  assert.deepEqual(buildModelsRequest(openrouter.value), { url: "https://openrouter.ai/api/v1/models", headers: { authorization: "Bearer k" } });
  assert.deepEqual(buildModelsRequest(local.value), { url: "http://localhost:1/v1/models", headers: {} });
  assert.deepEqual(extractModels({ data: [{ id: "b" }, { id: "a" }, { name: "no id" }, "junk"] }), ["a", "b"]);
  assert.deepEqual(extractModels("nonsense"), []);
});

test("describeSendProblem says what a status means and quotes what the provider said", () => {
  const http = (status: number, detail: string) => describeSendProblem({ kind: "http", status, detail });
  assert.equal(http(401, '{"type":"error","error":{"type":"authentication_error","message":"invalid x-api-key"}}'), "The provider rejected the API key. (401: invalid x-api-key)");
  assert.equal(http(402, '{"error":{"message":"Insufficient credits"}}'), "The provider account is out of credits. (402: Insufficient credits)");
  assert.equal(http(404, '{"error":{"message":"model: nope"}}'), "The provider does not know this model or address. (404: model: nope)");
  assert.equal(http(429, '{"error":"slow down"}'), "The provider is rate limiting you. Try again in a moment. (429: slow down)");
  assert.equal(http(529, ""), "The provider is having trouble. Try again in a moment. (529)");
  assert.equal(http(405, "<!doctype html><html>Not an API</html>"), "The provider does not know this model or address. (405)");
  assert.equal(http(400, "plain words"), "The provider rejected the request. (400: plain words)");
  assert.equal(describeSendProblem({ kind: "network", detail: "offline" }), "The provider could not be reached: offline");
});

test("checkConnection and listModels go through the same door as a tidy and name what stopped them", async () => {
  const seen: HttpRequest[] = [];
  const answering = (reply: unknown): Send => async request => {
    seen.push(request);
    return { ok: true, value: reply };
  };
  const settings = { ...blank, apiKey: "k" };
  assert.deepEqual(await checkConnection(settings, answering({ content: [{ type: "text", text: "OK" }] })), { ok: true, value: "OK" });
  assert.equal(seen[0]?.url, "https://api.anthropic.com/v1/messages");
  assert.deepEqual(await listModels(settings, answering({ data: [{ id: "claude-haiku-5-5" }] })), { ok: true, value: ["claude-haiku-5-5"] });
  assert.equal(seen[1]?.body, undefined);

  const missing = await checkConnection(blank, answering({}));
  assert.ok(!missing.ok);
  assert.equal(describeAskFailure(missing.problem), "Paste your API key in Zen Tidy's settings.");
  assert.equal(seen.length, 2, "nothing is sent without a key");
  // A provider that needs no model to list its models: OpenAI with a key but no model chosen yet.
  assert.equal((await listModels({ ...blank, provider: "openai", apiKey: "k" }, answering({ data: [] }))).ok, true);
  const rejected = await listModels(settings, async () => ({ ok: false, problem: { kind: "http", status: 401, detail: "" } }));
  assert.ok(!rejected.ok);
  assert.equal(describeAskFailure(rejected.problem), "The provider rejected the API key. (401)");
});
