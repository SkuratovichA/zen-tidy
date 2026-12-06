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
}

export type Result<Value, Problem> =
  | { readonly ok: true; readonly value: Value }
  | { readonly ok: false; readonly problem: Problem };

export const ok = <Value>(value: Value): Result<Value, never> => ({ ok: true, value });
export const fail = <Problem>(problem: Problem): Result<never, Problem> => ({ ok: false, problem });

/** Runs code that may throw and hands back what it returned or what it threw, as a value. */
export function tryCatch<Value>(work: () => Promise<Value>): Promise<Result<Value, unknown>>;
export function tryCatch<Value>(work: () => Value): Result<Value, unknown>;
export function tryCatch(work: () => unknown): Result<unknown, unknown> | Promise<Result<unknown, unknown>> {
  try {
    const value = work();
    return isPromiseLike(value) ? Promise.resolve(value).then(ok, fail) : ok(value);
  } catch (thrown) {
    return fail(thrown);
  }
}

// Not `instanceof Promise`: in the browser a promise made by another global, such as fetch's, is not this script's Promise.
const isPromiseLike = (value: unknown): value is PromiseLike<unknown> =>
  typeof value === "object" && value !== null && "then" in value && typeof value.then === "function";

/** What a thrown value says, for a message shown to the user. */
// Not `instanceof Error`: an error thrown by the browser's own code belongs to another global.
export const detailOf = (thrown: unknown): string =>
  isRecord(thrown) && typeof thrown.message === "string" ? thrown.message : String(thrown);

/** True when `value` is one of the listed literals. */
export const isOneOf = <const Options extends readonly string[]>(
  options: Options,
  value: unknown,
): value is Options[number] => typeof value === "string" && options.includes(value);

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
