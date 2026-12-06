// ==UserScript==
// @name           Zen Tidy
// @description    A Tidy button opposite Clear: an LLM sorts the loose tabs of the space into tab groups.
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
    openai: { kind: "openai", baseUrl: "https://api.openai.com/v1", model: "" },
    custom: { kind: "openai", baseUrl: "", model: "" },
  };

  const MEMORY_MAX_GROUPS = 40;
  const MEMORY_MAX_EXAMPLES = 4;
  const MEMORY_MAX_HOSTS = 6;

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

  /** The system and user texts of one tidy request. */
  function buildMessages({ prompt, tabs, existingGroups = [], memory = [], urlMode = "path" }) {
    const payload = {
      tabs: tabs.map(({ id, title, url }) => {
        const shared = shareableUrl(url, urlMode);
        return shared ? { id, title, url: shared } : { id, title };
      }),
    };
    if (existingGroups.length) payload.existingGroups = existingGroups;
    if (memory.length) payload.pastGroups = memory;
    const system = [
      (prompt || "").trim() || DEFAULT_PROMPT,
      memory.length
        ? "pastGroups shows how this person's tabs were grouped before: follow the same habits and reuse a past name when the subject is the same."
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

  /** Records applied groups: per group name, which hosts landed there and a few example titles. Returns a new memory object. */
  function rememberGroups(memory, applied, now = Date.now()) {
    const groups = { ...(memory?.groups ?? {}) };
    for (const { name, tabs } of applied) {
      const previous = groups[name] ?? { hosts: {}, examples: [], lastUsed: 0 };
      const hosts = { ...previous.hosts };
      const examples = [...previous.examples];
      for (const { title, url } of tabs) {
        const host = hostOf(url);
        if (host) hosts[host] = (hosts[host] ?? 0) + 1;
        if (title && !examples.includes(title)) examples.unshift(title);
      }
      groups[name] = { hosts, examples: examples.slice(0, MEMORY_MAX_EXAMPLES), lastUsed: now };
    }
    const kept = Object.entries(groups)
      .sort(([, a], [, b]) => b.lastUsed - a.lastUsed)
      .slice(0, MEMORY_MAX_GROUPS);
    return { version: 1, groups: Object.fromEntries(kept) };
  }

  /** The part of the memory that goes into a request: most recent groups first, top hosts and example titles. */
  function memoryForPrompt(memory, limit = 20) {
    return Object.entries(memory?.groups ?? {})
      .sort(([, a], [, b]) => b.lastUsed - a.lastUsed)
      .slice(0, limit)
      .map(([name, { hosts, examples }]) => ({
        name,
        hosts: Object.entries(hosts)
          .sort(([, a], [, b]) => b - a)
          .slice(0, MEMORY_MAX_HOSTS)
          .map(([host]) => host),
        examples,
      }));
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
    rememberGroups,
    memoryForPrompt,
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

  async function readMemory() {
    try {
      return await IOUtils.readJSON(memoryPath());
    } catch {
      return { version: 1, groups: {} };
    }
  }

  const inActiveSpace = tab => {
    const active = window.gZenWorkspaces?.activeWorkspace;
    const own = tab.getAttribute("zen-workspace-id");
    return !active || !own || own === active;
  };

  const isPlainGroup = group => group && !group.isZenFolder && !group.pinned;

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
      group => isPlainGroup(group) && group.tabs.length && group.tabs.every(tab => !tab.pinned && inActiveSpace(tab))
    );
  }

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

    const groups = plainGroups();
    const useMemory = pref("use_memory", true);
    const memory = useMemory ? await readMemory() : null;
    const described = tabs.map((tab, id) => ({
      id,
      title: tab.label,
      url: tab.linkedBrowser?.currentURI?.spec ?? "",
    }));

    const reply = await askModel(
      ZenTidyCore.buildMessages({
        prompt: pref("prompt"),
        tabs: described,
        existingGroups: groups.map(group => group.label).filter(Boolean),
        memory: memory ? ZenTidyCore.memoryForPrompt(memory) : [],
        urlMode: pref("url_mode", "path"),
      })
    );
    const plan = ZenTidyCore.parsePlan(reply, {
      tabIds: described.map(tab => tab.id),
      existingGroupNames: groups.map(group => group.label).filter(Boolean),
    });

    const applied = [];
    for (const { name, tabIds } of plan) {
      const members = tabIds.map(id => tabs[id]).filter(tab => tab.isConnected && !tab.closing && !tab.group);
      const existing = groups.find(group => group.label === name);
      if (existing) {
        if (!members.length) continue;
        existing.addTabs(members);
      } else {
        if (members.length < 2) continue;
        gBrowser.addTabGroup(members, { label: name, insertBefore: members[0] });
      }
      applied.push({ name, tabs: members.map(tab => described[tabs.indexOf(tab)]) });
    }

    if (useMemory && applied.length) {
      await IOUtils.writeJSON(memoryPath(), ZenTidyCore.rememberGroups(memory, applied));
    }
    return { grouped: applied.reduce((sum, group) => sum + group.tabs.length, 0), groups: applied.length };
  }

  let running = false;

  async function onCommand(button) {
    if (running) return;
    running = true;
    for (const each of document.querySelectorAll(`.${BUTTON_CLASS}`)) each.setAttribute("busy", "true");
    try {
      const { grouped, groups } = await tidy();
      button.setAttribute("tooltiptext", groups ? `Tidied ${grouped} tabs into ${groups} groups` : "Nothing to tidy");
    } catch (error) {
      console.error(error);
      button.setAttribute("tooltiptext", String(error.message ?? error));
      Services.prompt.alert(window, "Zen Tidy", String(error.message ?? error));
    } finally {
      running = false;
      for (const each of document.querySelectorAll(`.${BUTTON_CLASS}`)) each.removeAttribute("busy");
    }
  }

  /** Puts a Tidy button at the start of every separator row, opposite Zen's Clear button. */
  function ensureButtons() {
    for (const row of document.querySelectorAll(".pinned-tabs-container-separator")) {
      if (row.querySelector(`.${BUTTON_CLASS}`)) continue;
      const button = document.createXULElement("toolbarbutton");
      button.className = BUTTON_CLASS;
      button.setAttribute("label", "Tidy");
      button.setAttribute("tooltiptext", "Sort unpinned tabs into groups");
      button.addEventListener("command", () => onCommand(button));
      row.prepend(button);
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

  const start = () => {
    ensureButtons();
    // Zen builds one separator row per space, and builds them lazily.
    const root = document.getElementById("tabbrowser-tabs") ?? document.documentElement;
    new MutationObserver(scheduleEnsure).observe(root, { childList: true, subtree: true });
  };

  window.gZenTidy = { tidy, core: ZenTidyCore };
  if (window.gBrowserInit?.delayedStartupFinished) start();
  else window.addEventListener("load", start, { once: true });
}
