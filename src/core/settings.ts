import { EFFORTS, PROVIDER_IDS, URL_MODES, isOneOf } from "./domain.ts";
import type { Settings } from "./domain.ts";

// The one description of every setting. The Sine preferences file, the
// extension's settings page and the code that reads preferences all come from it.

interface Described {
  readonly key: keyof Settings;
  /** Name of the browser preference that stores it. */
  readonly pref: string;
  readonly label: string;
  readonly description?: string;
}

interface Choice {
  readonly value: string;
  readonly label: string;
}

export type TextSpec = Described & {
  readonly kind: "text" | "secret" | "longtext";
  readonly default: string;
  readonly placeholder?: string;
};
export type ChoiceSpec = Described & { readonly kind: "choice"; readonly default: string; readonly options: readonly Choice[] };
export type ToggleSpec = Described & { readonly kind: "toggle"; readonly default: boolean };
export type SettingSpec = TextSpec | ChoiceSpec | ToggleSpec;

export const SETTINGS = [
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
      { value: "custom", label: "Custom OpenAI-compatible API (Ollama, ...)" },
    ],
  },
  {
    key: "apiKey",
    pref: "zen-tidy.api_key",
    kind: "secret",
    label: "API key",
    default: "",
    placeholder: "sk-...",
    description: "Your own key. It is kept in this browser profile's preferences and sent only to the provider you chose.",
  },
  {
    key: "model",
    pref: "zen-tidy.model",
    kind: "text",
    label: "Model",
    default: "",
    placeholder: "claude-haiku-5-5",
    description:
      "Empty uses claude-haiku-5-5 with Claude and anthropic/claude-haiku-5.5 with OpenRouter. OpenAI and custom providers need a model name.",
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
      { value: "", label: "Do not send (for models without an effort setting)" },
    ],
  },
  {
    key: "baseUrl",
    pref: "zen-tidy.base_url",
    kind: "text",
    label: "API address (custom provider)",
    default: "",
    placeholder: "http://localhost:11434/v1",
    description: "Base address of an OpenAI-compatible API. Empty uses the chosen provider's own address.",
  },
  {
    key: "prompt",
    pref: "zen-tidy.prompt",
    kind: "longtext",
    label: "How to tidy",
    default: "",
    placeholder: "Group by Jira ticket or GitHub PR; keep everything about one trip together",
    description: "Describe in your own words how tabs should be grouped. Empty uses the built-in instructions.",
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
      { value: "none", label: "Title only" },
    ],
    description: "Query strings and fragments are never sent.",
  },
  {
    key: "useMemory",
    pref: "zen-tidy.use_memory",
    kind: "toggle",
    label: "Remember past groupings",
    default: true,
    description:
      "Remembers the last 10 groups of each space, with a few of their tabs, in zen-tidy-memory.json in your profile folder, and shows them to the model next time. A group you renamed or dragged a tab into after a tidy counts as a correction and weighs more.",
  },
  {
    key: "followOpener",
    pref: "zen-tidy.follow_opener",
    kind: "toggle",
    label: "Keep new tabs in their group",
    default: false,
    description:
      "A link opened in a new tab (Cmd+click, middle click) from a tab that sits in a folder or a group opens right below that tab, inside the same folder or group, instead of at the top of the sidebar.",
  },
] as const satisfies readonly SettingSpec[];

/** The preference that makes the mod forget everything; a checkbox in Sine's settings, which can only flip preferences. */
export const CLEAR_MEMORY_PREF = "zen-tidy.clear_memory";

export type SettingKey = (typeof SETTINGS)[number]["key"];
export type SettingValue = string | boolean;

export const specOf = (key: string): SettingSpec | undefined => SETTINGS.find(spec => spec.key === key);

/** Reads preferences by name; the browser's preference service behind a two-method face. */
export interface PrefReader {
  string(pref: string, fallback: string): string;
  boolean(pref: string, fallback: boolean): boolean;
}

const prefOf = (key: SettingKey): string => SETTINGS.find(spec => spec.key === key)?.pref ?? "";

/** The settings as stored, with anything unknown replaced by its default. */
export function readSettings(prefs: PrefReader): Settings {
  const text = (key: SettingKey): string => prefs.string(prefOf(key), "");
  const provider = prefs.string(prefOf("provider"), "claude");
  const effort = prefs.string(prefOf("effort"), "low");
  const urlMode = prefs.string(prefOf("urlMode"), "path");
  return {
    provider: isOneOf(PROVIDER_IDS, provider) ? provider : "claude",
    apiKey: text("apiKey"),
    model: text("model"),
    effort: isOneOf(EFFORTS, effort) ? effort : "low",
    baseUrl: text("baseUrl"),
    prompt: text("prompt"),
    urlMode: isOneOf(URL_MODES, urlMode) ? urlMode : "path",
    useMemory: prefs.boolean(prefOf("useMemory"), true),
    followOpener: prefs.boolean(prefOf("followOpener"), false),
  };
}

/** Whether `value` may be stored for the setting: the right type, and a listed option for a choice. */
export function acceptsValue(spec: SettingSpec, value: SettingValue): boolean {
  if (spec.kind === "toggle") return typeof value === "boolean";
  if (typeof value !== "string") return false;
  return spec.kind !== "choice" || spec.options.some(option => option.value === value);
}
