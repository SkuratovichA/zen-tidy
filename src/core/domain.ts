// The vocabulary of the mod. Everything else is functions between these types.

export const URL_MODES = ["path", "host", "none"] as const;
/** How much of a tab's address leaves the browser: host and path, host only, or nothing. */
export type UrlMode = (typeof URL_MODES)[number];

export const EFFORTS = ["low", "medium", "high", ""] as const;
/** The reasoning effort asked of the model; "" sends no effort at all. */
export type Effort = (typeof EFFORTS)[number];

export const PROVIDER_IDS = ["claude", "openrouter", "openai", "custom"] as const;
export type ProviderId = (typeof PROVIDER_IDS)[number];

/** A tab as the browser knows it. */
export interface TabFacts {
  readonly title: string;
  readonly url: string;
}

/** A tab as it may leave the browser or be kept in the memory: the address is already cut down. */
export interface SharedTab {
  readonly title: string;
  readonly url?: string;
}

/** A group of tabs as it stands in the sidebar. */
export interface GroupSnapshot {
  readonly groupId: string;
  readonly name: string;
  readonly tabs: readonly SharedTab[];
}

/** A remembered group. `corrected` means the user renamed it or put a tab into it by hand. */
export interface MemoryExample extends GroupSnapshot {
  readonly corrected: boolean;
  readonly at: number;
  /** The group held more tabs than the memory keeps. */
  readonly more?: true;
}

export interface Memory {
  readonly version: 2;
  readonly spaces: Readonly<Record<string, { readonly examples: readonly MemoryExample[] }>>;
}

export const EMPTY_MEMORY: Memory = { version: 2, spaces: {} };

/** One group of the model's plan after validation; `tabIds` index the tabs that were sent. */
export interface PlannedGroup {
  readonly name: string;
  readonly existing: boolean;
  readonly tabIds: readonly number[];
}

export interface Settings {
  readonly provider: ProviderId;
  readonly apiKey: string;
  readonly model: string;
  readonly effort: Effort;
  readonly baseUrl: string;
  readonly prompt: string;
  readonly urlMode: UrlMode;
  readonly useMemory: boolean;
  /** A tab opened from a tab in a group or folder joins that group. */
  readonly followOpener: boolean;
}

export type Result<Value, Problem> =
  | { readonly ok: true; readonly value: Value }
  | { readonly ok: false; readonly problem: Problem };

export const ok = <Value>(value: Value): Result<Value, never> => ({ ok: true, value });
export const fail = <Problem>(problem: Problem): Result<never, Problem> => ({ ok: false, problem });

/** True when `value` is one of the listed literals. */
export const isOneOf = <const Options extends readonly string[]>(
  options: Options,
  value: unknown,
): value is Options[number] => typeof value === "string" && options.includes(value);

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
