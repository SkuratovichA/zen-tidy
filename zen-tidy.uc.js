// ==UserScript==
// @name           Zen Tidy
// @description    A Tidy button next to Clear: an LLM sorts the loose tabs of the space into tab groups.
// @include        chrome://browser/content/browser.xhtml
// ==/UserScript==

// The first half of this file is pure logic with no browser APIs, so that
// `node --test` can load it. The second half runs only inside a Zen window.

const ZenTidyCore = (() => {
  const DEFAULT_PROMPT = [
    "Group browser tabs the way their owner thinks about the work, not by website.",
    "Tabs about one Jira ticket, one GitHub pull request or issue, one document, one trip,",
    "one purchase or one research question belong together, even across different sites.",
    "Name a group after its subject in 1 to 4 words; put a ticket key or PR number first when there is one.",
    "Prefer an existing group when a tab fits it. Leave a tab out when nothing fits: a group needs at least two tabs.",
  ].join(" ");

  const OUTPUT_RULES = [
    "Reply with JSON only, no prose and no code fence, in this shape:",
    '{"groups":[{"name":"<group name>","tabs":[<tab id>, ...]}]}',
    "Use each tab id at most once. To add tabs to an existing group, reuse its exact name.",
  ].join("\n");

  const PROVIDERS = {
    claude: { kind: "anthropic", baseUrl: "https://api.anthropic.com/v1", model: "claude-haiku-5-5" },
    openrouter: { kind: "openai", baseUrl: "https://openrouter.ai/api/v1", model: "anthropic/claude-haiku-5.5" },
    openai: { kind: "openai", baseUrl: "https://api.openai.com/v1", model: "" },
    custom: { kind: "openai", baseUrl: "", model: "" },
  };

  const MEMORY_MAX_EXAMPLES = 10;
  const EXAMPLE_MAX_TABS = 6;

  const CSS = `
.pinned-tabs-container-separator .zen-tidy-button[busy] {
  pointer-events: none;
}
.pinned-tabs-container-separator .zen-tidy-button[busy] .toolbarbutton-text {
  opacity: 1 !important;
  animation: zen-tidy-pulse 1s ease-in-out infinite;
}
@keyframes zen-tidy-pulse {
  50% { opacity: 0.3; }
}
@media (prefers-reduced-motion: reduce) {
  .pinned-tabs-container-separator .zen-tidy-button[busy] .toolbarbutton-text { animation: none; }
}
`;

  /** Host of a URL, or "" when it has none (about:, file:, garbage). */
  function hostOf(url) {
    try {
      return new URL(url).host.replace(/^www\./, "");
    } catch {
      return "";
    }
  }

  /** What of a tab's address is sent: "path" = host and path, "host" = host only, "none" = nothing. Never the query or the fragment. */
  function shareableUrl(url, mode) {
    if (mode === "none") return "";
    const host = hostOf(url);
    if (!host) return "";
    if (mode === "host") return host;
    const { pathname } = new URL(url);
    return pathname === "/" ? host : host + pathname;
  }

  /** A tab as it is sent to the provider and kept in the memory: its title, and its address cut down to what the user allows. */
  function shareTab({ title, url }, urlMode = "path") {
    const shared = shareableUrl(url, urlMode);
    return shared ? { title, url: shared } : { title };
  }

  /** The system and user texts of one tidy request. */
  function buildMessages({ prompt, tabs, existingGroups = [], memory = [], urlMode = "path" }) {
    const payload = {
      tabs: tabs.map(({ id, title, url }) => ({ id, ...shareTab({ title, url }, urlMode) })),
    };
    if (existingGroups.length) payload.existingGroups = existingGroups;
    if (memory.length) payload.pastGroups = memory;
    const system = [
      (prompt || "").trim() || DEFAULT_PROMPT,
      memory.length
        ? "pastGroups shows how this person's tabs were grouped before: follow the same habits and reuse a past name when the subject is the same. A group marked correctedByUser was renamed or rearranged by hand after an earlier tidy, so it outweighs everything else."
        : "",
      OUTPUT_RULES,
    ]
      .filter(Boolean)
      .join("\n\n");
    return { system, user: JSON.stringify(payload) };
  }

  /** The first balanced JSON object or array in a model reply, which may be wrapped in prose or a code fence. */
  function extractJson(text) {
    const start = text.search(/[{[]/);
    if (start < 0) throw new Error("The model's reply holds no JSON.");
    const open = text[start];
    const close = open === "{" ? "}" : "]";
    let depth = 0;
    let inString = false;
    for (let i = start; i < text.length; i++) {
      const ch = text[i];
      if (inString) {
        if (ch === "\\") i++;
        else if (ch === '"') inString = false;
      } else if (ch === '"') inString = true;
      else if (ch === open) depth++;
      else if (ch === close && --depth === 0) return JSON.parse(text.slice(start, i + 1));
    }
    throw new Error("The model's reply holds unfinished JSON.");
  }

  /**
   * Turns a model reply into a plan that is safe to apply: unknown and repeated
   * tab ids are dropped, same-named groups are merged, and a new group with a
   * single tab is dropped (one tab may still join an existing group).
   */
  function parsePlan(text, { tabIds, existingGroupNames = [] }) {
    const parsed = extractJson(text);
    const rawGroups = Array.isArray(parsed) ? parsed : parsed.groups;
    if (!Array.isArray(rawGroups)) throw new Error('The model\'s reply has no "groups" list.');
    const known = new Set(tabIds);
    const used = new Set();
    const existingByKey = new Map(existingGroupNames.map(name => [name.trim().toLowerCase(), name]));
    const byKey = new Map();
    for (const raw of rawGroups) {
      const name = typeof raw?.name === "string" ? raw.name.trim() : "";
      const ids = Array.isArray(raw?.tabs) ? raw.tabs : raw?.tabIds;
      if (!name || !Array.isArray(ids)) continue;
      const key = name.toLowerCase();
      const group = byKey.get(key) ?? {
        name: existingByKey.get(key) ?? name,
        existing: existingByKey.has(key),
        tabIds: [],
      };
      for (const id of ids) {
        if (!known.has(id) || used.has(id)) continue;
        used.add(id);
        group.tabIds.push(id);
      }
      byKey.set(key, group);
    }
    return [...byKey.values()].filter(group => group.tabIds.length >= (group.existing ? 1 : 2));
  }

  const tabKey = tab => `${tab.title}\n${tab.url ?? ""}`;

  /**
   * Updates one space's list of remembered groups and returns the new list, newest first, ten at most.
   * `groups` are `{ groupId, name, tabs: [{ title, url? }] }` with tabs already cut down by shareTab.
   * With `observed: false` they are what a tidy has just made. With `observed: true` they are the groups
   * as they stand before the next tidy: one that was renamed, or holds a tab the memory did not put there,
   * or was made by hand, is marked `corrected`.
   */
  function rememberExamples(examples = [], groups, { now = Date.now(), observed = false } = {}) {
    const next = [...examples];
    for (const { groupId, name, tabs } of groups) {
      if (!name || !tabs.length) continue;
      const index = next.findIndex(example => example.groupId === groupId);
      const previous = index >= 0 ? next[index] : null;
      const entry = { groupId, name, tabs: tabs.slice(0, EXAMPLE_MAX_TABS), corrected: previous?.corrected ?? false, at: now };
      if (tabs.length > EXAMPLE_MAX_TABS) entry.more = true;
      if (observed) {
        if (!previous) entry.corrected = true;
        else {
          const known = new Set(previous.tabs.map(tabKey));
          const renamed = previous.name !== name;
          const gained = !previous.more && entry.tabs.some(tab => !known.has(tabKey(tab)));
          if (renamed || gained) entry.corrected = true;
          else entry.at = previous.at;
        }
      }
      if (previous) next[index] = entry;
      else next.push(entry);
    }
    return next.sort((a, b) => b.at - a.at).slice(0, MEMORY_MAX_EXAMPLES);
  }

  /** The remembered groups as they go into a request. */
  function examplesForPrompt(examples = []) {
    return examples.map(({ name, tabs, corrected }) => (corrected ? { name, tabs, correctedByUser: true } : { name, tabs }));
  }

  /** Fills a provider preset with the user's overrides and says what is missing. */
  function resolveProvider({ provider, apiKey, model, baseUrl, effort }) {
    const preset = PROVIDERS[provider] ?? PROVIDERS.claude;
    const resolved = {
      kind: preset.kind,
      baseUrl: ((baseUrl || "").trim() || preset.baseUrl).replace(/\/+$/, ""),
      model: (model || "").trim() || preset.model,
      apiKey: (apiKey || "").trim(),
      effort: (effort || "").trim(),
    };
    if (!resolved.baseUrl) throw new Error("Zen Tidy: set the API address in the mod's settings.");
    if (!resolved.model) throw new Error("Zen Tidy: set the model in the mod's settings.");
    if (!resolved.apiKey && provider !== "custom") {
      throw new Error("Zen Tidy: paste your API key in the mod's settings.");
    }
    return resolved;
  }

  /** The HTTP request of one tidy call. Two wire formats cover everything: Anthropic Messages and OpenAI chat completions. */
  function buildRequest(resolved, { system, user }) {
    if (resolved.kind === "anthropic") {
      const body = {
        model: resolved.model,
        max_tokens: 4096,
        system,
        messages: [{ role: "user", content: user }],
      };
      if (resolved.effort) body.output_config = { effort: resolved.effort };
      return {
        url: `${resolved.baseUrl}/messages`,
        headers: {
          "content-type": "application/json",
          "x-api-key": resolved.apiKey,
          "anthropic-version": "2026-10-21",
        },
        body,
      };
    }
    const headers = { "content-type": "application/json" };
    if (resolved.apiKey) headers.authorization = `Bearer ${resolved.apiKey}`;
    const body = {
      model: resolved.model,
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
    };
    if (resolved.effort) body.reasoning_effort = resolved.effort;
    return { url: `${resolved.baseUrl}/chat/completions`, headers, body };
  }

  /** The text of a provider's reply. */
  function extractReplyText(kind, json) {
    if (kind === "anthropic") {
      if (json?.stop_reason === "refusal") throw new Error("The model declined the request.");
      const text = (json?.content ?? [])
        .filter(block => block.type === "text")
        .map(block => block.text)
        .join("");
      if (!text) throw new Error("The model returned no text.");
      return text;
    }
    const text = json?.choices?.[0]?.message?.content;
    if (typeof text !== "string" || !text) throw new Error("The model returned no text.");
    return text;
  }

  return {
    DEFAULT_PROMPT,
    PROVIDERS,
    hostOf,
    shareableUrl,
    buildMessages,
    extractJson,
    parsePlan,
    shareTab,
    rememberExamples,
    examplesForPrompt,
    CSS,
    resolveProvider,
    buildRequest,
    extractReplyText,
  };
})();

if (typeof module !== "undefined") module.exports = ZenTidyCore;

// ---------------------------------------------------------------------------
// Browser part
// ---------------------------------------------------------------------------

if (typeof window !== "undefined" && window.gBrowser && !window.gZenTidy) {
  const PREF = "zen-tidy.";
  const BUTTON_CLASS = "zen-tidy-button";
  const STYLE_ID = "zen-tidy-style";
  const CLEAR_SELECTOR = ".zen-workspace-close-unpinned-tabs-button";
  const MEMORY_FILE = "zen-tidy-memory.json";

  const pref = (name, fallback = "") => {
    const key = PREF + name;
    switch (Services.prefs.getPrefType(key)) {
      case Services.prefs.PREF_STRING:
        return Services.prefs.getStringPref(key, fallback);
      case Services.prefs.PREF_BOOL:
        return Services.prefs.getBoolPref(key, fallback);
      default:
        return fallback;
    }
  };

  const memoryPath = () => PathUtils.join(PathUtils.profileDir, MEMORY_FILE);

  /** The memory file: `{ version: 2, spaces: { <space id>: { examples: [...] } } }`. */
  async function readMemory() {
    try {
      const memory = await IOUtils.readJSON(memoryPath());
      if (memory?.version === 2 && memory.spaces) return memory;
    } catch {}
    return { version: 2, spaces: {} };
  }

  async function clearMemory(spaceId) {
    if (!spaceId) return IOUtils.remove(memoryPath(), { ignoreAbsent: true });
    const memory = await readMemory();
    delete memory.spaces[spaceId];
    return IOUtils.writeJSON(memoryPath(), memory);
  }

  const activeSpace = () => window.gZenWorkspaces?.activeWorkspace || "default";

  const inActiveSpace = tab => {
    const active = window.gZenWorkspaces?.activeWorkspace;
    const own = tab.getAttribute("zen-workspace-id");
    return !active || !own || own === active;
  };

  /** Unpinned tabs of the active space that sit in no group and no folder. */
  function looseTabs() {
    return gBrowser.tabs.filter(
      tab =>
        !tab.pinned &&
        !tab.closing &&
        !tab.group &&
        !tab.hasAttribute("zen-essential") &&
        !tab.hasAttribute("zen-glance-tab") &&
        !tab.hasAttribute("zen-empty-tab") &&
        inActiveSpace(tab)
    );
  }

  /** Tab groups (not Zen folders) among the unpinned tabs of the active space. */
  function plainGroups() {
    return (gBrowser.tabGroups ?? []).filter(
      group =>
        !group.isZenFolder &&
        !group.pinned &&
        group.tabs.length &&
        group.tabs.every(tab => !tab.pinned && inActiveSpace(tab))
    );
  }

  const tabFacts = tab => ({ title: tab.label, url: tab.linkedBrowser?.currentURI?.spec ?? "" });

  async function askModel(messages) {
    const resolved = ZenTidyCore.resolveProvider({
      provider: pref("provider", "claude"),
      apiKey: pref("api_key"),
      model: pref("model"),
      baseUrl: pref("base_url"),
      effort: pref("effort", "low"),
    });
    const { url, headers, body } = ZenTidyCore.buildRequest(resolved, messages);
    const response = await fetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      credentials: "omit",
      signal: AbortSignal.timeout(60_000),
    });
    if (!response.ok) {
      throw new Error(`Zen Tidy: the provider answered ${response.status}: ${(await response.text()).slice(0, 300)}`);
    }
    return ZenTidyCore.extractReplyText(resolved.kind, await response.json());
  }

  async function tidy() {
    const selected = gBrowser.selectedTabs.length > 1 ? new Set(gBrowser.selectedTabs) : null;
    const tabs = looseTabs().filter(tab => !selected || selected.has(tab));
    if (tabs.length < 2) return { grouped: 0, groups: 0 };

    const urlMode = pref("url_mode", "path");
    const groups = plainGroups();
    const groupNames = groups.map(group => group.label).filter(Boolean);
    const describeGroup = group => ({
      groupId: group.id,
      name: group.label,
      tabs: group.tabs.map(tab => ZenTidyCore.shareTab(tabFacts(tab), urlMode)),
    });

    // What the groups look like now, before this tidy, is where the user's own
    // renames and drags since the last tidy show up.
    const useMemory = pref("use_memory", true);
    const space = activeSpace();
    const memory = useMemory ? await readMemory() : null;
    let examples = memory
      ? ZenTidyCore.rememberExamples(memory.spaces[space]?.examples, groups.map(describeGroup), { observed: true })
      : [];

    const described = tabs.map((tab, id) => ({ id, ...tabFacts(tab) }));
    const reply = await askModel(
      ZenTidyCore.buildMessages({
        prompt: pref("prompt"),
        tabs: described,
        existingGroups: groupNames,
        memory: ZenTidyCore.examplesForPrompt(examples),
        urlMode,
      })
    );
    const plan = ZenTidyCore.parsePlan(reply, {
      tabIds: described.map(tab => tab.id),
      existingGroupNames: groupNames,
    });

    const touched = [];
    let grouped = 0;
    for (const { name, tabIds } of plan) {
      const members = tabIds.map(id => tabs[id]).filter(tab => tab.isConnected && !tab.closing && !tab.group);
      let group = groups.find(each => each.label === name);
      if (group) {
        if (!members.length) continue;
        group.addTabs(members);
      } else {
        if (members.length < 2) continue;
        group = gBrowser.addTabGroup(members, { label: name, insertBefore: members[0] });
      }
      grouped += members.length;
      if (group) touched.push(group);
    }

    if (memory) {
      examples = ZenTidyCore.rememberExamples(examples, touched.map(describeGroup));
      memory.spaces[space] = { examples };
      await IOUtils.writeJSON(memoryPath(), memory);
    }
    return { grouped, groups: touched.length };
  }

  let running = false;
  const buttons = () => document.querySelectorAll(`.${BUTTON_CLASS}`);

  async function onCommand(button) {
    if (running) return;
    running = true;
    for (const each of buttons()) each.setAttribute("busy", "true");
    try {
      const { grouped, groups } = await tidy();
      button.setAttribute("tooltiptext", groups ? `Tidied ${grouped} tabs into ${groups} groups` : "Nothing to tidy");
    } catch (error) {
      console.error(error);
      button.setAttribute("tooltiptext", String(error.message ?? error));
      Services.prompt.alert(window, "Zen Tidy", String(error.message ?? error));
    } finally {
      running = false;
      for (const each of buttons()) each.removeAttribute("busy");
    }
  }

  /** Puts a Tidy button right before Zen's Clear button in every separator row; it inherits Clear's look from Zen's own stylesheet. */
  function ensureButtons() {
    for (const row of document.querySelectorAll(".pinned-tabs-container-separator")) {
      if (row.querySelector(`.${BUTTON_CLASS}`)) continue;
      const button = document.createXULElement("toolbarbutton");
      button.className = BUTTON_CLASS;
      button.setAttribute("label", "Tidy");
      button.setAttribute("tooltiptext", "Sort unpinned tabs into groups");
      button.addEventListener("command", () => onCommand(button));
      const clear = row.querySelector(CLEAR_SELECTOR);
      if (clear) clear.before(button);
      else row.append(button);
    }
  }

  let scheduled = false;
  const scheduleEnsure = () => {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      ensureButtons();
    });
  };

  // Zen builds one separator row per space, and builds them lazily.
  const observer = new MutationObserver(scheduleEnsure);

  // Sine's settings can only flip preferences, so "clear the memory" is a checkbox that unticks itself.
  const clearPrefObserver = {
    observe() {
      if (!pref("clear_memory", false)) return;
      clearMemory().finally(() => Services.prefs.setBoolPref(PREF + "clear_memory", false));
    },
  };

  const start = () => {
    if (!document.getElementById(STYLE_ID)) {
      const style = document.createElementNS("http://www.w3.org/1999/xhtml", "style");
      style.id = STYLE_ID;
      style.textContent = ZenTidyCore.CSS;
      document.documentElement.appendChild(style);
    }
    ensureButtons();
    observer.observe(document.getElementById("tabbrowser-tabs") ?? document.documentElement, {
      childList: true,
      subtree: true,
    });
    Services.prefs.addObserver(PREF + "clear_memory", clearPrefObserver);
  };

  /** Removes everything the mod added to this window. */
  const stop = () => {
    observer.disconnect();
    Services.prefs.removeObserver(PREF + "clear_memory", clearPrefObserver);
    for (const each of buttons()) each.remove();
    document.getElementById(STYLE_ID)?.remove();
    delete window.gZenTidy;
  };

  window.gZenTidy = { tidy, stop, readMemory, clearMemory, activeSpace, core: ZenTidyCore };
  if (document.readyState === "complete") start();
  else window.addEventListener("load", start, { once: true });
}
