// ==UserScript==
// @name           Zen Tidy
// @description    A Tidy button next to Clear: an LLM sorts the loose tabs of the space into tab groups.
// @include        chrome://browser/content/browser.xhtml
// ==/UserScript==
// Generated from src/ by "pnpm build". Do not edit.
"use strict";
(() => {
  // src/core/domain.ts
  var URL_MODES = ["path", "host", "none"];
  var EFFORTS = ["low", "medium", "high", ""];
  var PROVIDER_IDS = ["claude", "openrouter", "openai", "custom"];
  var EMPTY_MEMORY = { version: 2, spaces: {} };
  var ok = (value) => ({ ok: true, value });
  var fail = (problem) => ({ ok: false, problem });
  function tryCatch(work) {
    try {
      const value = work();
      return isPromiseLike(value) ? Promise.resolve(value).then(ok, fail) : ok(value);
    } catch (thrown) {
      return fail(thrown);
    }
  }
  var isPromiseLike = (value) => typeof value === "object" && value !== null && "then" in value && typeof value.then === "function";
  var detailOf = (thrown) => isRecord(thrown) && typeof thrown.message === "string" ? thrown.message : String(thrown);
  var isOneOf = (options, value) => typeof value === "string" && options.includes(value);
  var isRecord = (value) => typeof value === "object" && value !== null && !Array.isArray(value);

  // src/core/settings.ts
  var SETTINGS = [
    {
      key: "provider",
      pref: "zen-tidy.provider",
      kind: "choice",
      label: "Provider",
      default: "claude",
      options: [
        { value: "claude", label: "Claude (Anthropic API)" },
        { value: "openrouter", label: "OpenRouter" },
        { value: "openai", label: "OpenAI" },
        { value: "custom", label: "Custom OpenAI-compatible API (Ollama, ...)" }
      ]
    },
    {
      key: "apiKey",
      pref: "zen-tidy.api_key",
      kind: "secret",
      label: "API key",
      default: "",
      placeholder: "sk-...",
      description: "Your own key. It is kept in this browser profile's preferences and sent only to the provider you chose."
    },
    {
      key: "model",
      pref: "zen-tidy.model",
      kind: "text",
      suggest: "models",
      label: "Model",
      default: "",
      placeholder: "claude-haiku-5-5",
      description: "Empty uses claude-haiku-5-5 with Claude and anthropic/claude-haiku-5.5 with OpenRouter. OpenAI and custom providers need a model name."
    },
    {
      key: "effort",
      pref: "zen-tidy.effort",
      kind: "choice",
      label: "Effort",
      default: "low",
      options: [
        { value: "low", label: "Low" },
        { value: "medium", label: "Medium" },
        { value: "high", label: "High" },
        { value: "", label: "Do not send (for models without an effort setting)" }
      ]
    },
    {
      key: "baseUrl",
      pref: "zen-tidy.base_url",
      kind: "text",
      label: "API address (custom provider)",
      default: "",
      placeholder: "http://localhost:11434/v1",
      description: "Base address of an OpenAI-compatible API. Empty uses the chosen provider's own address."
    },
    {
      key: "prompt",
      pref: "zen-tidy.prompt",
      kind: "longtext",
      label: "How to tidy",
      default: "",
      placeholder: "Group by Jira ticket or GitHub PR; keep everything about one trip together",
      description: "Describe in your own words how tabs should be grouped. Empty uses the built-in instructions."
    },
    {
      key: "urlMode",
      pref: "zen-tidy.url_mode",
      kind: "choice",
      label: "What to send about each tab",
      default: "path",
      options: [
        { value: "path", label: "Title, site and path (best grouping)" },
        { value: "host", label: "Title and site" },
        { value: "none", label: "Title only" }
      ],
      description: "Query strings and fragments are never sent."
    },
    {
      key: "useMemory",
      pref: "zen-tidy.use_memory",
      kind: "toggle",
      label: "Remember past groupings",
      default: true,
      description: "Remembers the last 10 groups of each space, with a few of their tabs, in zen-tidy-memory.json in your profile folder, and shows them to the model next time. A group you renamed or dragged a tab into after a tidy counts as a correction and weighs more."
    }
  ];
  var CLEAR_MEMORY_PREF = "zen-tidy.clear_memory";
  var prefOf = (key) => SETTINGS.find((spec) => spec.key === key)?.pref ?? "";
  function readSettings(prefs2) {
    const text = (key) => prefs2.string(prefOf(key), "");
    const provider = prefs2.string(prefOf("provider"), "claude");
    const effort = prefs2.string(prefOf("effort"), "low");
    const urlMode = prefs2.string(prefOf("urlMode"), "path");
    return {
      provider: isOneOf(PROVIDER_IDS, provider) ? provider : "claude",
      apiKey: text("apiKey"),
      model: text("model"),
      effort: isOneOf(EFFORTS, effort) ? effort : "low",
      baseUrl: text("baseUrl"),
      prompt: text("prompt"),
      urlMode: isOneOf(URL_MODES, urlMode) ? urlMode : "path",
      useMemory: prefs2.boolean(prefOf("useMemory"), true)
    };
  }

  // node_modules/.pnpm/ts-pattern@5.9.2/node_modules/ts-pattern/dist/index.js
  var t = /* @__PURE__ */ Symbol.for("@ts-pattern/matcher");
  var e = /* @__PURE__ */ Symbol.for("@ts-pattern/isVariadic");
  var n = "@ts-pattern/anonymous-select-key";
  var r = (t2) => Boolean(t2 && "object" == typeof t2);
  var i = (e2) => e2 && !!e2[t];
  var o = (n2, s2, c2) => {
    if (i(n2)) {
      const e2 = n2[t](), { matched: r2, selections: i2 } = e2.match(s2);
      return r2 && i2 && Object.keys(i2).forEach((t2) => c2(t2, i2[t2])), r2;
    }
    if (r(n2)) {
      if (!r(s2)) return false;
      if (Array.isArray(n2)) {
        if (!Array.isArray(s2)) return false;
        let t2 = [], r2 = [], u2 = [];
        for (const o2 of n2.keys()) {
          const s3 = n2[o2];
          i(s3) && s3[e] ? u2.push(s3) : u2.length ? r2.push(s3) : t2.push(s3);
        }
        if (u2.length) {
          if (u2.length > 1) throw new Error("Pattern error: Using `...P.array(...)` several times in a single pattern is not allowed.");
          if (s2.length < t2.length + r2.length) return false;
          const e2 = s2.slice(0, t2.length), n3 = 0 === r2.length ? [] : s2.slice(-r2.length), i2 = s2.slice(t2.length, 0 === r2.length ? Infinity : -r2.length);
          return t2.every((t3, n4) => o(t3, e2[n4], c2)) && r2.every((t3, e3) => o(t3, n3[e3], c2)) && (0 === u2.length || o(u2[0], i2, c2));
        }
        return n2.length === s2.length && n2.every((t3, e2) => o(t3, s2[e2], c2));
      }
      return Reflect.ownKeys(n2).every((e2) => {
        const r2 = n2[e2];
        return (e2 in s2 || i(u2 = r2) && "optional" === u2[t]().matcherType) && o(r2, s2[e2], c2);
        var u2;
      });
    }
    return Object.is(s2, n2);
  };
  var s = (e2) => {
    var n2, o2, u2;
    return r(e2) ? i(e2) ? null != (n2 = null == (o2 = (u2 = e2[t]()).getSelectionKeys) ? void 0 : o2.call(u2)) ? n2 : [] : Array.isArray(e2) ? c(e2, s) : c(Object.values(e2), s) : [];
  };
  var c = (t2, e2) => t2.reduce((t3, n2) => t3.concat(e2(n2)), []);
  function u(...t2) {
    if (1 === t2.length) {
      const [e2] = t2;
      return (t3) => o(e2, t3, () => {
      });
    }
    if (2 === t2.length) {
      const [e2, n2] = t2;
      return o(e2, n2, () => {
      });
    }
    throw new Error(`isMatching wasn't given the right number of arguments: expected 1 or 2, received ${t2.length}.`);
  }
  function a(t2) {
    return Object.assign(t2, { optional: () => h(t2), and: (e2) => d(t2, e2), or: (e2) => y(t2, e2), select: (e2) => void 0 === e2 ? v(t2) : v(e2, t2) });
  }
  function l(t2) {
    return Object.assign(((t3) => Object.assign(t3, { [Symbol.iterator]() {
      let n2 = 0;
      const r2 = [{ value: Object.assign(t3, { [e]: true }), done: false }, { done: true, value: void 0 }];
      return { next: () => {
        var t4;
        return null != (t4 = r2[n2++]) ? t4 : r2.at(-1);
      } };
    } }))(t2), { optional: () => l(h(t2)), select: (e2) => l(void 0 === e2 ? v(t2) : v(e2, t2)) });
  }
  function h(e2) {
    return a({ [t]: () => ({ match: (t2) => {
      let n2 = {};
      const r2 = (t3, e3) => {
        n2[t3] = e3;
      };
      return void 0 === t2 ? (s(e2).forEach((t3) => r2(t3, void 0)), { matched: true, selections: n2 }) : { matched: o(e2, t2, r2), selections: n2 };
    }, getSelectionKeys: () => s(e2), matcherType: "optional" }) });
  }
  var f = (t2, e2) => {
    for (const n2 of t2) if (!e2(n2)) return false;
    return true;
  };
  var g = (t2, e2) => {
    for (const [n2, r2] of t2.entries()) if (!e2(r2, n2)) return false;
    return true;
  };
  var m = (t2, e2) => {
    const n2 = Reflect.ownKeys(t2);
    for (const r2 of n2) if (!e2(r2, t2[r2])) return false;
    return true;
  };
  function d(...e2) {
    return a({ [t]: () => ({ match: (t2) => {
      let n2 = {};
      const r2 = (t3, e3) => {
        n2[t3] = e3;
      };
      return { matched: e2.every((e3) => o(e3, t2, r2)), selections: n2 };
    }, getSelectionKeys: () => c(e2, s), matcherType: "and" }) });
  }
  function y(...e2) {
    return a({ [t]: () => ({ match: (t2) => {
      let n2 = {};
      const r2 = (t3, e3) => {
        n2[t3] = e3;
      };
      return c(e2, s).forEach((t3) => r2(t3, void 0)), { matched: e2.some((e3) => o(e3, t2, r2)), selections: n2 };
    }, getSelectionKeys: () => c(e2, s), matcherType: "or" }) });
  }
  function p(e2) {
    return { [t]: () => ({ match: (t2) => ({ matched: Boolean(e2(t2)) }) }) };
  }
  function v(...e2) {
    const r2 = "string" == typeof e2[0] ? e2[0] : void 0, i2 = 2 === e2.length ? e2[1] : "string" == typeof e2[0] ? void 0 : e2[0];
    return a({ [t]: () => ({ match: (t2) => {
      let e3 = { [null != r2 ? r2 : n]: t2 };
      return { matched: void 0 === i2 || o(i2, t2, (t3, n2) => {
        e3[t3] = n2;
      }), selections: e3 };
    }, getSelectionKeys: () => [null != r2 ? r2 : n].concat(void 0 === i2 ? [] : s(i2)) }) });
  }
  function b(t2) {
    return true;
  }
  function w(t2) {
    return "number" == typeof t2;
  }
  function S(t2) {
    return "string" == typeof t2;
  }
  function j(t2) {
    return "bigint" == typeof t2;
  }
  var K = a(p(b));
  var O = a(p(b));
  var E = K;
  var x = (t2) => Object.assign(a(t2), { startsWith: (e2) => {
    return x(d(t2, (n2 = e2, p((t3) => S(t3) && t3.startsWith(n2)))));
    var n2;
  }, endsWith: (e2) => {
    return x(d(t2, (n2 = e2, p((t3) => S(t3) && t3.endsWith(n2)))));
    var n2;
  }, minLength: (e2) => x(d(t2, ((t3) => p((e3) => S(e3) && e3.length >= t3))(e2))), length: (e2) => x(d(t2, ((t3) => p((e3) => S(e3) && e3.length === t3))(e2))), maxLength: (e2) => x(d(t2, ((t3) => p((e3) => S(e3) && e3.length <= t3))(e2))), includes: (e2) => {
    return x(d(t2, (n2 = e2, p((t3) => S(t3) && t3.includes(n2)))));
    var n2;
  }, regex: (e2) => {
    return x(d(t2, (n2 = e2, p((t3) => S(t3) && Boolean(t3.match(n2))))));
    var n2;
  } });
  var A = x(p(S));
  var N = (t2) => Object.assign(a(t2), { between: (e2, n2) => N(d(t2, ((t3, e3) => p((n3) => w(n3) && t3 <= n3 && e3 >= n3))(e2, n2))), lt: (e2) => N(d(t2, ((t3) => p((e3) => w(e3) && e3 < t3))(e2))), gt: (e2) => N(d(t2, ((t3) => p((e3) => w(e3) && e3 > t3))(e2))), lte: (e2) => N(d(t2, ((t3) => p((e3) => w(e3) && e3 <= t3))(e2))), gte: (e2) => N(d(t2, ((t3) => p((e3) => w(e3) && e3 >= t3))(e2))), int: () => N(d(t2, p((t3) => w(t3) && Number.isInteger(t3)))), finite: () => N(d(t2, p((t3) => w(t3) && Number.isFinite(t3)))), positive: () => N(d(t2, p((t3) => w(t3) && t3 > 0))), negative: () => N(d(t2, p((t3) => w(t3) && t3 < 0))) });
  var P = N(p(w));
  var k = (t2) => Object.assign(a(t2), { between: (e2, n2) => k(d(t2, ((t3, e3) => p((n3) => j(n3) && t3 <= n3 && e3 >= n3))(e2, n2))), lt: (e2) => k(d(t2, ((t3) => p((e3) => j(e3) && e3 < t3))(e2))), gt: (e2) => k(d(t2, ((t3) => p((e3) => j(e3) && e3 > t3))(e2))), lte: (e2) => k(d(t2, ((t3) => p((e3) => j(e3) && e3 <= t3))(e2))), gte: (e2) => k(d(t2, ((t3) => p((e3) => j(e3) && e3 >= t3))(e2))), positive: () => k(d(t2, p((t3) => j(t3) && t3 > 0))), negative: () => k(d(t2, p((t3) => j(t3) && t3 < 0))) });
  var T = k(p(j));
  var B = a(p(function(t2) {
    return "boolean" == typeof t2;
  }));
  var _ = a(p(function(t2) {
    return "symbol" == typeof t2;
  }));
  var W = a(p(function(t2) {
    return null == t2;
  }));
  var $ = a(p(function(t2) {
    return null != t2;
  }));
  var z = { __proto__: null, matcher: t, optional: h, array: function(...e2) {
    return l({ [t]: () => ({ match: (t2) => {
      if (!Array.isArray(t2)) return { matched: false };
      if (0 === e2.length) return { matched: true };
      const n2 = e2[0];
      let r2 = {};
      if (0 === t2.length) return s(n2).forEach((t3) => {
        r2[t3] = [];
      }), { matched: true, selections: r2 };
      const i2 = (t3, e3) => {
        r2[t3] = (r2[t3] || []).concat([e3]);
      };
      return { matched: t2.every((t3) => o(n2, t3, i2)), selections: r2 };
    }, getSelectionKeys: () => 0 === e2.length ? [] : s(e2[0]) }) });
  }, set: function(...e2) {
    return a({ [t]: () => ({ match: (t2) => {
      if (!(t2 instanceof Set)) return { matched: false };
      let n2 = {};
      if (0 === t2.size) return { matched: true, selections: n2 };
      if (0 === e2.length) return { matched: true };
      const r2 = (t3, e3) => {
        n2[t3] = (n2[t3] || []).concat([e3]);
      }, i2 = e2[0];
      return { matched: f(t2, (t3) => o(i2, t3, r2)), selections: n2 };
    }, getSelectionKeys: () => 0 === e2.length ? [] : s(e2[0]) }) });
  }, map: function(...e2) {
    return a({ [t]: () => ({ match: (t2) => {
      if (!(t2 instanceof Map)) return { matched: false };
      let n2 = {};
      if (0 === t2.size) return { matched: true, selections: n2 };
      const r2 = (t3, e3) => {
        n2[t3] = (n2[t3] || []).concat([e3]);
      };
      if (0 === e2.length) return { matched: true };
      var i2;
      if (1 === e2.length) throw new Error(`\`P.map\` wasn't given enough arguments. Expected (key, value), received ${null == (i2 = e2[0]) ? void 0 : i2.toString()}`);
      const [s2, c2] = e2;
      return { matched: g(t2, (t3, e3) => {
        const n3 = o(s2, e3, r2), i3 = o(c2, t3, r2);
        return n3 && i3;
      }), selections: n2 };
    }, getSelectionKeys: () => 0 === e2.length ? [] : [...s(e2[0]), ...s(e2[1])] }) });
  }, record: function(...e2) {
    return a({ [t]: () => ({ match: (t2) => {
      if (null === t2 || "object" != typeof t2 || Array.isArray(t2)) return { matched: false };
      var n2;
      if (0 === e2.length) throw new Error(`\`P.record\` wasn't given enough arguments. Expected (value) or (key, value), received ${null == (n2 = e2[0]) ? void 0 : n2.toString()}`);
      let r2 = {};
      const i2 = (t3, e3) => {
        r2[t3] = (r2[t3] || []).concat([e3]);
      }, [s2, c2] = 1 === e2.length ? [A, e2[0]] : e2;
      return { matched: m(t2, (t3, e3) => {
        const n3 = "string" != typeof t3 || Number.isNaN(Number(t3)) ? null : Number(t3), r3 = null !== n3 && o(s2, n3, i2), u2 = o(s2, t3, i2), a2 = o(c2, e3, i2);
        return (u2 || r3) && a2;
      }), selections: r2 };
    }, getSelectionKeys: () => 0 === e2.length ? [] : [...s(e2[0]), ...s(e2[1])] }) });
  }, intersection: d, union: y, not: function(e2) {
    return a({ [t]: () => ({ match: (t2) => ({ matched: !o(e2, t2, () => {
    }) }), getSelectionKeys: () => [], matcherType: "not" }) });
  }, when: p, select: v, any: K, unknown: O, _: E, string: A, number: P, bigint: T, boolean: B, symbol: _, nullish: W, nonNullable: $, instanceOf: function(t2) {
    return a(p(/* @__PURE__ */ (function(t3) {
      return (e2) => e2 instanceof t3;
    })(t2)));
  }, shape: function(t2) {
    return a(p(u(t2)));
  } };
  var I = class extends Error {
    constructor(t2) {
      let e2;
      try {
        e2 = JSON.stringify(t2);
      } catch (n2) {
        e2 = t2;
      }
      super(`Pattern matching error: no pattern matches value ${e2}`), this.input = void 0, this.input = t2;
    }
  };
  var L = { matched: false, value: void 0 };
  function M(t2) {
    return new R(t2, L);
  }
  var R = class _R {
    constructor(t2, e2) {
      this.input = void 0, this.state = void 0, this.input = t2, this.state = e2;
    }
    with(...t2) {
      if (this.state.matched) return this;
      const e2 = t2[t2.length - 1], r2 = [t2[0]];
      let i2;
      3 === t2.length && "function" == typeof t2[1] ? i2 = t2[1] : t2.length > 2 && r2.push(...t2.slice(1, t2.length - 1));
      let s2 = false, c2 = {};
      const u2 = (t3, e3) => {
        s2 = true, c2[t3] = e3;
      }, a2 = !r2.some((t3) => o(t3, this.input, u2)) || i2 && !Boolean(i2(this.input)) ? L : { matched: true, value: e2(s2 ? n in c2 ? c2[n] : c2 : this.input, this.input) };
      return new _R(this.input, a2);
    }
    when(t2, e2) {
      if (this.state.matched) return this;
      const n2 = Boolean(t2(this.input));
      return new _R(this.input, n2 ? { matched: true, value: e2(this.input, this.input) } : L);
    }
    otherwise(t2) {
      return this.state.matched ? this.state.value : t2(this.input);
    }
    exhaustive(t2 = F) {
      return this.state.matched ? this.state.value : t2(this.input);
    }
    run() {
      return this.exhaustive();
    }
    returnType() {
      return this;
    }
    narrow() {
      return this;
    }
  };
  function F(t2) {
    throw new I(t2);
  }

  // src/core/provider.ts
  var PROVIDERS = {
    claude: { wire: "anthropic", baseUrl: "https://api.anthropic.com/v1", model: "claude-haiku-5-5", needsKey: true },
    openrouter: { wire: "openai", baseUrl: "https://openrouter.ai/api/v1", model: "anthropic/claude-haiku-5.5", needsKey: true },
    openai: { wire: "openai", baseUrl: "https://api.openai.com/v1", model: "", needsKey: true },
    custom: { wire: "openai", baseUrl: "", model: "", needsKey: false }
  };
  var describeSettingsProblem = (problem) => M(problem).with("missing-address", () => "Set the API address in Zen Tidy's settings.").with("missing-model", () => "Set the model in Zen Tidy's settings.").with("missing-key", () => "Paste your API key in Zen Tidy's settings.").exhaustive();
  function resolveEndpoint(settings) {
    const preset = PROVIDERS[settings.provider];
    const baseUrl = (settings.baseUrl.trim() || preset.baseUrl).replace(/\/+$/, "");
    const apiKey = settings.apiKey.trim();
    if (!baseUrl) return fail("missing-address");
    if (!apiKey && preset.needsKey) return fail("missing-key");
    return ok({ wire: preset.wire, baseUrl, apiKey });
  }
  function resolveProvider(settings) {
    const endpoint = resolveEndpoint(settings);
    if (!endpoint.ok) return endpoint;
    const model = settings.model.trim() || PROVIDERS[settings.provider].model;
    if (!model) return fail("missing-model");
    return ok({ ...endpoint.value, model, effort: settings.effort });
  }
  var signature = ({ wire, apiKey }) => M(wire).with("anthropic", () => ({ "x-api-key": apiKey, "anthropic-version": "2026-10-21" })).with("openai", () => apiKey ? { authorization: `Bearer ${apiKey}` } : {}).exhaustive();
  var buildModelsRequest = (endpoint) => ({
    url: `${endpoint.baseUrl}/models${endpoint.wire === "anthropic" ? "?limit=1000" : ""}`,
    headers: signature(endpoint)
  });
  var extractModels = (json) => (isRecord(json) && Array.isArray(json.data) ? json.data : []).flatMap((model) => isRecord(model) && typeof model.id === "string" ? [model.id] : []).toSorted();
  function buildRequest(provider, { system, user }) {
    return M(provider.wire).with("anthropic", () => ({
      url: `${provider.baseUrl}/messages`,
      headers: { "content-type": "application/json", ...signature(provider) },
      body: {
        model: provider.model,
        max_tokens: 4096,
        system,
        messages: [{ role: "user", content: user }],
        ...provider.effort ? { output_config: { effort: provider.effort } } : {}
      }
    })).with("openai", () => ({
      url: `${provider.baseUrl}/chat/completions`,
      headers: { "content-type": "application/json", ...signature(provider) },
      body: {
        model: provider.model,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user }
        ],
        ...provider.effort ? { reasoning_effort: provider.effort } : {}
      }
    })).exhaustive();
  }
  var describeReplyProblem = (problem) => M(problem).with("refused", () => "The model declined the request.").with("empty", () => "The model returned no text.").exhaustive();
  var anthropicText = (json) => (Array.isArray(json.content) ? json.content : []).map((block) => isRecord(block) && block.type === "text" && typeof block.text === "string" ? block.text : "").join("");
  var openaiText = (json) => {
    const first = Array.isArray(json.choices) ? json.choices[0] : void 0;
    const message = isRecord(first) ? first.message : void 0;
    return isRecord(message) && typeof message.content === "string" ? message.content : "";
  };
  function extractReplyText(wire, json) {
    if (!isRecord(json)) return fail("empty");
    if (wire === "anthropic" && json.stop_reason === "refusal") return fail("refused");
    const text = M(wire).with("anthropic", () => anthropicText(json)).with("openai", () => openaiText(json)).exhaustive();
    return text ? ok(text) : fail("empty");
  }
  var providerMessage = (detail) => {
    const parsed = tryCatch(() => JSON.parse(detail));
    const error = parsed.ok && isRecord(parsed.value) ? parsed.value.error : void 0;
    if (typeof error === "string") return error;
    if (isRecord(error) && typeof error.message === "string") return error.message;
    return detail.trimStart().startsWith("<") ? "" : detail.trim().slice(0, 200);
  };
  var meaningOf = (status) => M(status).with(401, 403, () => "The provider rejected the API key.").with(402, () => "The provider account is out of credits.").with(404, 405, () => "The provider does not know this model or address.").with(408, 429, () => "The provider is rate limiting you. Try again in a moment.").when((code) => code >= 500, () => "The provider is having trouble. Try again in a moment.").otherwise(() => "The provider rejected the request.");
  var describeSendProblem = (problem) => M(problem).with({ kind: "http" }, ({ status, detail }) => {
    const said = providerMessage(detail);
    return `${meaningOf(status)} (${status}${said ? `: ${said}` : ""})`;
  }).with({ kind: "network" }, ({ detail }) => `The provider could not be reached: ${detail}`).exhaustive();
  var describeAskFailure = (failure) => M(failure).with({ kind: "settings" }, ({ problem }) => describeSettingsProblem(problem)).with({ kind: "send" }, ({ problem }) => describeSendProblem(problem)).with({ kind: "reply" }, ({ problem }) => describeReplyProblem(problem)).exhaustive();
  async function ask(settings, messages, send) {
    const provider = resolveProvider(settings);
    if (!provider.ok) return fail({ kind: "settings", problem: provider.problem });
    const sent = await send(buildRequest(provider.value, messages));
    if (!sent.ok) return fail({ kind: "send", problem: sent.problem });
    const reply = extractReplyText(provider.value.wire, sent.value);
    return reply.ok ? reply : fail({ kind: "reply", problem: reply.problem });
  }
  var checkConnection = (settings, send) => ask(settings, { system: "Reply with the single word OK.", user: "ping" }, send);
  async function listModels(settings, send) {
    const endpoint = resolveEndpoint(settings);
    if (!endpoint.ok) return fail({ kind: "settings", problem: endpoint.problem });
    const sent = await send(buildModelsRequest(endpoint.value));
    return sent.ok ? ok(extractModels(sent.value)) : fail({ kind: "send", problem: sent.problem });
  }

  // src/core/memory.ts
  var MEMORY_MAX_EXAMPLES = 10;
  var EXAMPLE_MAX_TABS = 6;
  var tabKey = (tab) => `${tab.title}
${tab.url ?? ""}`;
  function wasCorrected(previous, group) {
    if (!previous) return true;
    if (previous.name !== group.name) return true;
    if (previous.more) return false;
    const known = new Set(previous.tabs.map(tabKey));
    return group.tabs.slice(0, EXAMPLE_MAX_TABS).some((tab) => !known.has(tabKey(tab)));
  }
  function toExample(previous, group, sighting, now) {
    const corrected = sighting === "observed" ? wasCorrected(previous, group) : false;
    const untouched = sighting === "observed" && previous !== void 0 && !corrected;
    return {
      groupId: group.groupId,
      name: group.name,
      tabs: group.tabs.slice(0, EXAMPLE_MAX_TABS),
      corrected: corrected || (previous?.corrected ?? false),
      at: untouched ? previous.at : now,
      ...group.tabs.length > EXAMPLE_MAX_TABS ? { more: true } : {}
    };
  }
  function rememberExamples(examples, groups, sighting, now = Date.now()) {
    const seen = groups.filter((group) => group.name && group.tabs.length);
    const seenIds = new Set(seen.map((group) => group.groupId));
    const byId = new Map(examples.map((example) => [example.groupId, example]));
    return [
      ...seen.map((group) => toExample(byId.get(group.groupId), group, sighting, now)),
      ...examples.filter((example) => !seenIds.has(example.groupId))
    ].sort((a2, b2) => b2.at - a2.at).slice(0, MEMORY_MAX_EXAMPLES);
  }

  // src/core/plan.ts
  var describePlanProblem = (problem) => M(problem).with("no-json", () => "The model's reply holds no JSON.").with("unfinished-json", () => "The model's reply holds unfinished JSON.").with("no-groups", () => `The model's reply has no "groups" list.`).exhaustive();
  function extractJson(text) {
    const start2 = text.search(/[{[]/);
    if (start2 < 0) return fail("no-json");
    const close = text[start2] === "{" ? "}" : "]";
    const ends = [...text.matchAll(/[}\]]/g)].filter((found) => found.index > start2 && found[0] === close).map((found) => found.index);
    const parsed = ends.values().map((end) => tryCatch(() => JSON.parse(text.slice(start2, end + 1)))).find((attempt) => attempt.ok);
    if (parsed?.ok) return ok(parsed.value);
    return fail(ends.length ? "no-json" : "unfinished-json");
  }
  var groupsOf = (parsed) => {
    if (Array.isArray(parsed)) return parsed;
    if (isRecord(parsed) && Array.isArray(parsed.groups)) return parsed.groups;
    return null;
  };
  var idsOf = (raw) => {
    if (Array.isArray(raw.tabs)) return raw.tabs;
    if (Array.isArray(raw.tabIds)) return raw.tabIds;
    return [];
  };
  function parsePlan(text, { tabCount, existingGroupNames }) {
    const json = extractJson(text);
    if (!json.ok) return json;
    const rawGroups = groupsOf(json.value);
    if (!rawGroups) return fail("no-groups");
    const existingByKey = new Map(existingGroupNames.map((name) => [name.trim().toLowerCase(), name]));
    const used = /* @__PURE__ */ new Set();
    const byKey = /* @__PURE__ */ new Map();
    for (const raw of rawGroups) {
      if (!isRecord(raw) || typeof raw.name !== "string" || !raw.name.trim()) continue;
      const key = raw.name.trim().toLowerCase();
      const group = byKey.get(key) ?? {
        name: existingByKey.get(key) ?? raw.name.trim(),
        existing: existingByKey.has(key),
        tabIds: []
      };
      for (const id of idsOf(raw)) {
        if (typeof id !== "number" || !Number.isInteger(id) || id < 0 || id >= tabCount || used.has(id)) continue;
        used.add(id);
        group.tabIds.push(id);
      }
      byKey.set(key, group);
    }
    return ok([...byKey.values()].filter((group) => group.tabIds.length >= (group.existing ? 1 : 2)));
  }

  // src/core/prompt.ts
  var DEFAULT_PROMPT = [
    "Group browser tabs the way their owner thinks about the work, not by website.",
    "Tabs about one Jira ticket, one GitHub pull request or issue, one document, one trip,",
    "one purchase or one research question belong together, even across different sites.",
    "Name a group after its subject in 1 to 4 words; put a ticket key or PR number first when there is one.",
    "Prefer an existing group when a tab fits it. Leave a tab out when nothing fits: a group needs at least two tabs."
  ].join(" ");
  var MEMORY_RULES = "pastGroups shows how this person's tabs were grouped before: follow the same habits and reuse a past name when the subject is the same. A group marked correctedByUser was renamed or rearranged by hand after an earlier tidy, so it outweighs everything else.";
  var OUTPUT_RULES = [
    "Reply with JSON only, no prose and no code fence, in this shape:",
    '{"groups":[{"name":"<group name>","tabs":[<tab id>, ...]}]}',
    "Use each tab id at most once. To add tabs to an existing group, reuse its exact name."
  ].join("\n");
  var examplesForPrompt = (examples) => examples.map(({ name, tabs, corrected }) => corrected ? { name, tabs, correctedByUser: true } : { name, tabs });
  function buildMessages({ prompt, tabs, existingGroups, pastGroups }) {
    const system = [prompt.trim() || DEFAULT_PROMPT, pastGroups.length ? MEMORY_RULES : "", OUTPUT_RULES].filter(Boolean).join("\n\n");
    const user = JSON.stringify({
      tabs: tabs.map((tab, id) => ({ id, ...tab })),
      ...existingGroups.length ? { existingGroups } : {},
      ...pastGroups.length ? { pastGroups } : {}
    });
    return { system, user };
  }

  // src/core/share.ts
  function hostOf(url) {
    return URL.canParse(url) ? new URL(url).host.replace(/^www\./, "") : "";
  }
  function shareableUrl(url, mode) {
    const host = hostOf(url);
    if (!host) return "";
    return M(mode).with("none", () => "").with("host", () => host).with("path", () => {
      const { pathname } = new URL(url);
      return pathname === "/" ? host : host + pathname;
    }).exhaustive();
  }
  function shareTab({ title, url }, mode) {
    const shared = shareableUrl(url, mode);
    return shared ? { title, url: shared } : { title };
  }

  // src/core/tidy.ts
  var describeFailure = (failure) => M(failure).with({ kind: z.union("settings", "send", "reply") }, describeAskFailure).with({ kind: "plan" }, ({ problem }) => describePlanProblem(problem)).with({ kind: "unexpected" }, ({ detail }) => `Something went wrong: ${detail}`).exhaustive();
  var failed = (failure) => ({ kind: "failed", failure });
  var snapshot = (group, urlMode) => ({
    groupId: group.groupId,
    name: group.name,
    tabs: group.tabs.map((tab) => shareTab(tab, urlMode))
  });
  async function tidy(ports) {
    const tabs = ports.looseTabs();
    if (tabs.length < 2) return { kind: "nothing-to-do" };
    const settings = ports.settings();
    const provider = resolveProvider(settings);
    if (!provider.ok) return failed({ kind: "settings", problem: provider.problem });
    const groups = ports.groups();
    const space = ports.spaceId();
    const memory = settings.useMemory ? await ports.readMemory() : null;
    const observed = memory ? rememberExamples(memory.spaces[space]?.examples ?? [], groups.map((group) => snapshot(group, settings.urlMode)), "observed", ports.now()) : [];
    ports.sorting(tabs.map((tab) => tab.handle));
    const outcome = await tryCatch(async () => {
      const existingGroupNames = groups.map((group) => group.name).filter(Boolean);
      const reply = await ask(
        settings,
        buildMessages({
          prompt: settings.prompt,
          tabs: tabs.map((tab) => shareTab(tab, settings.urlMode)),
          existingGroups: existingGroupNames,
          pastGroups: examplesForPrompt(observed)
        }),
        ports.send
      );
      if (!reply.ok) return failed(reply.problem);
      const plan = parsePlan(reply.value, { tabCount: tabs.length, existingGroupNames });
      if (!plan.ok) return failed({ kind: "plan", problem: plan.problem });
      const touched = /* @__PURE__ */ new Map();
      for (const planned of plan.value) {
        const handles = planned.tabIds.flatMap((id) => tabs[id]?.handle ?? []);
        const existing = groups.find((group) => group.name === planned.name);
        const applied = existing ? { groupId: existing.groupId, moved: ports.addToGroup(existing.groupId, handles) } : ports.createGroup(planned.name, handles);
        if (applied?.moved) touched.set(applied.groupId, (touched.get(applied.groupId) ?? 0) + applied.moved);
      }
      if (memory) {
        const made = ports.groups().filter((group) => touched.has(group.groupId));
        const examples = rememberExamples(observed, made.map((group) => snapshot(group, settings.urlMode)), "applied", ports.now());
        await ports.writeMemory({ version: 2, spaces: { ...memory.spaces, [space]: { examples } } });
      }
      const grouped = [...touched.values()].reduce((sum, moved) => sum + moved, 0);
      return grouped ? { kind: "tidied", grouped, groups: touched.size } : { kind: "nothing-to-do" };
    });
    ports.sorting([]);
    return outcome.ok ? outcome.value : failed({ kind: "unexpected", detail: detailOf(outcome.problem) });
  }

  // src/browser/zen.ts
  var MEMORY_FILE = "zen-tidy-memory.json";
  var SORTING_ATTRIBUTE = "zen-tidy-sorting";
  var memoryPath = () => PathUtils.join(PathUtils.profileDir, MEMORY_FILE);
  var isMemory = (value) => isRecord(value) && value.version === 2 && isRecord(value.spaces);
  async function readMemory() {
    const stored = await tryCatch(() => IOUtils.readJSON(memoryPath()));
    return stored.ok && isMemory(stored.value) ? stored.value : EMPTY_MEMORY;
  }
  async function clearMemory(spaceId) {
    if (!spaceId) return IOUtils.remove(memoryPath(), { ignoreAbsent: true });
    const { [spaceId]: _forgotten, ...spaces } = (await readMemory()).spaces;
    await IOUtils.writeJSON(memoryPath(), { version: 2, spaces });
  }
  var prefs = {
    string: (pref, fallback) => Services.prefs.getPrefType(pref) === Services.prefs.PREF_STRING ? Services.prefs.getStringPref(pref, fallback) : fallback,
    boolean: (pref, fallback) => Services.prefs.getPrefType(pref) === Services.prefs.PREF_BOOL ? Services.prefs.getBoolPref(pref, fallback) : fallback
  };
  var activeSpace = () => gZenWorkspaces?.activeWorkspace || "default";
  var inActiveSpace = (tab) => {
    const own = tab.getAttribute("zen-workspace-id");
    return !gZenWorkspaces?.activeWorkspace || !own || own === gZenWorkspaces.activeWorkspace;
  };
  var isLoose = (tab) => tab.isConnected && !tab.pinned && !tab.closing && !tab.group && !tab.hasAttribute("zen-essential") && !tab.hasAttribute("zen-glance-tab") && !tab.hasAttribute("zen-empty-tab") && inActiveSpace(tab);
  var facts = (tab) => ({ title: tab.label, url: tab.linkedBrowser?.currentURI?.spec ?? "" });
  var plainGroups = () => (gBrowser.tabGroups ?? []).filter(
    (group) => !group.isZenFolder && !group.pinned && group.tabs.length > 0 && group.tabs.every((tab) => !tab.pinned && inActiveSpace(tab))
  );
  function looseTabs() {
    const selected = gBrowser.selectedTabs.length > 1 ? new Set(gBrowser.selectedTabs) : null;
    return gBrowser.tabs.filter((tab) => isLoose(tab) && (!selected || selected.has(tab))).map((tab) => ({ ...facts(tab), handle: tab }));
  }
  var zenPorts = {
    settings: () => readSettings(prefs),
    spaceId: activeSpace,
    looseTabs,
    groups: () => plainGroups().map((group) => ({ groupId: group.id, name: group.label, tabs: group.tabs.map(facts) })),
    addToGroup(groupId, tabs) {
      const group = plainGroups().find((each) => each.id === groupId);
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
    writeMemory: async (memory) => {
      await IOUtils.writeJSON(memoryPath(), memory);
    },
    async send({ url, headers, body }) {
      const unreachable = (thrown) => fail({ kind: "network", detail: detailOf(thrown) });
      const response = await tryCatch(
        () => fetch(url, {
          headers,
          credentials: "omit",
          signal: AbortSignal.timeout(6e4),
          ...body ? { method: "POST", body: JSON.stringify(body) } : {}
        })
      );
      if (!response.ok) return unreachable(response.problem);
      const text = await tryCatch(() => response.value.text());
      if (!text.ok) return unreachable(text.problem);
      if (!response.value.ok) return fail({ kind: "http", status: response.value.status, detail: text.value.slice(0, 300) });
      const parsed = tryCatch(() => JSON.parse(text.value));
      return parsed.ok ? ok(parsed.value) : unreachable(parsed.problem);
    },
    sorting(tabs) {
      for (const tab of document.querySelectorAll(`[${SORTING_ATTRIBUTE}]`)) tab.removeAttribute(SORTING_ATTRIBUTE);
      tabs.forEach((tab, index) => {
        tab.setAttribute(SORTING_ATTRIBUTE, "");
        tab.style.setProperty("--zen-tidy-delay", `${index % 8 * 90}ms`);
      });
    },
    now: () => Date.now()
  };

  // src/browser/styles.ts
  var BUTTON_CLASS = "zen-tidy-button";
  var ROW_SELECTOR = ".pinned-tabs-container-separator";
  var CSS = `
${ROW_SELECTOR} .${BUTTON_CLASS}[state="running"] {
  pointer-events: none !important;
}
${ROW_SELECTOR} .${BUTTON_CLASS}:not([state="idle"]) .toolbarbutton-text {
  opacity: 1 !important;
}
${ROW_SELECTOR} .${BUTTON_CLASS}[state="running"] .toolbarbutton-text {
  background: linear-gradient(90deg, currentColor 0%, currentColor 35%, transparent 50%, currentColor 65%, currentColor 100%) 0 0 / 300% 100%;
  background-clip: text;
  -webkit-text-fill-color: transparent;
  animation: zen-tidy-sweep 1.1s linear infinite;
}
${ROW_SELECTOR}:has(.${BUTTON_CLASS}[state="running"]) toolbarseparator {
  background: linear-gradient(90deg, var(--zen-pinned-separator-color) 0%, var(--zen-primary-color, AccentColor) 50%, var(--zen-pinned-separator-color) 100%) 0 0 / 200% 100%;
  animation: zen-tidy-sweep 1.1s linear infinite;
}
.tabbrowser-tab[${SORTING_ATTRIBUTE}] .tab-background {
  animation: zen-tidy-breathe 1.2s ease-in-out infinite;
  animation-delay: var(--zen-tidy-delay, 0ms);
}
@keyframes zen-tidy-sweep {
  from { background-position: 100% 0; }
  to { background-position: -100% 0; }
}
@keyframes zen-tidy-breathe {
  50% { background-color: color-mix(in srgb, var(--zen-primary-color, AccentColor) 22%, transparent); }
}
@media (prefers-reduced-motion: reduce) {
  ${ROW_SELECTOR} .${BUTTON_CLASS} .toolbarbutton-text,
  ${ROW_SELECTOR} toolbarseparator,
  .tabbrowser-tab[${SORTING_ATTRIBUTE}] .tab-background {
    animation: none !important;
  }
}
`;

  // src/browser/button.ts
  var CLEAR_SELECTOR = ".zen-workspace-close-unpinned-tabs-button";
  var RESULT_SHOWN_MS = 2500;
  var face = (state) => M(state).with({ kind: "idle" }, () => ({ label: "Tidy", tooltip: "Sort unpinned tabs into groups", disabled: false })).with({ kind: "running" }, () => ({ label: "Tidying", tooltip: "Sorting your tabs...", disabled: true })).with({ kind: "finished", outcome: { kind: "tidied" } }, ({ outcome }) => ({
    label: `Tidied ${outcome.grouped}`,
    tooltip: `Tidied ${outcome.grouped} tabs into ${outcome.groups} groups`,
    disabled: false
  })).with({ kind: "finished", outcome: { kind: "nothing-to-do" } }, () => ({
    label: "Nothing to tidy",
    tooltip: "No loose tabs that belong together",
    disabled: false
  })).with({ kind: "finished", outcome: { kind: "failed" } }, ({ outcome }) => ({
    label: "Tidy failed",
    tooltip: describeFailure(outcome.failure),
    disabled: false
  })).exhaustive();
  var buttons = () => [...document.querySelectorAll(`.${BUTTON_CLASS}`)];
  function paint(button, state) {
    const { label, tooltip, disabled } = face(state);
    button.setAttribute("state", state.kind);
    button.setAttribute("label", label);
    button.setAttribute("tooltiptext", tooltip);
    button.toggleAttribute("disabled", disabled);
  }
  function createButtons(run) {
    let state = { kind: "idle" };
    let resetTimer;
    const show = (next) => {
      state = next;
      for (const button of buttons()) paint(button, state);
    };
    async function press() {
      if (state.kind === "running") return;
      window.clearTimeout(resetTimer);
      show({ kind: "running" });
      const ran = await tryCatch(run);
      const outcome = ran.ok ? ran.value : { kind: "failed", failure: { kind: "unexpected", detail: detailOf(ran.problem) } };
      show({ kind: "finished", outcome });
      if (outcome.kind === "failed") Services.prompt.alert(window, "Zen Tidy", describeFailure(outcome.failure));
      resetTimer = window.setTimeout(() => show({ kind: "idle" }), RESULT_SHOWN_MS);
    }
    function ensure() {
      for (const row of document.querySelectorAll(ROW_SELECTOR)) {
        if (row.querySelector(`.${BUTTON_CLASS}`)) continue;
        const button = document.createXULElement("toolbarbutton");
        button.className = BUTTON_CLASS;
        button.addEventListener("command", () => void press());
        paint(button, state);
        const clear = row.querySelector(CLEAR_SELECTOR);
        if (clear) clear.before(button);
        else row.append(button);
      }
    }
    function remove() {
      window.clearTimeout(resetTimer);
      for (const button of buttons()) button.remove();
    }
    return { ensure, remove, press };
  }

  // src/browser/main.ts
  var STYLE_ID = "zen-tidy-style";
  var report = (result) => result.ok ? result : { ok: false, problem: describeAskFailure(result.problem) };
  function start() {
    const run = () => tidy(zenPorts);
    const buttons2 = createButtons(run);
    const style = document.createElementNS("http://www.w3.org/1999/xhtml", "style");
    style.id = STYLE_ID;
    style.textContent = CSS;
    document.documentElement.appendChild(style);
    let scheduled = false;
    const observer = new MutationObserver(() => {
      if (scheduled) return;
      scheduled = true;
      requestAnimationFrame(() => {
        scheduled = false;
        buttons2.ensure();
      });
    });
    observer.observe(document.getElementById("tabbrowser-tabs") ?? document.documentElement, { childList: true, subtree: true });
    buttons2.ensure();
    const clearObserver = {
      observe() {
        if (!prefs.boolean(CLEAR_MEMORY_PREF, false)) return;
        void clearMemory().finally(() => Services.prefs.setBoolPref(CLEAR_MEMORY_PREF, false));
      }
    };
    Services.prefs.addObserver(CLEAR_MEMORY_PREF, clearObserver);
    window.gZenTidy = {
      tidy: run,
      // Both answer with JSON text: the settings page lives in another compartment.
      check: async () => JSON.stringify(report(await checkConnection(readSettings(prefs), zenPorts.send))),
      models: async () => JSON.stringify(report(await listModels(readSettings(prefs), zenPorts.send))),
      readMemory,
      clearMemory,
      /** Removes everything the mod added to this window. */
      stop() {
        observer.disconnect();
        Services.prefs.removeObserver(CLEAR_MEMORY_PREF, clearObserver);
        zenPorts.sorting([]);
        buttons2.remove();
        style.remove();
        delete window.gZenTidy;
      }
    };
  }
  if (window.gBrowser && !window.gZenTidy) {
    if (document.readyState === "complete") start();
    else window.addEventListener("load", start, { once: true });
  }
})();
