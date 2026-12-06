// The slice of Firefox's and Zen's privileged window that the mod touches.
// These are not published types; each member was checked against Zen 1.25.1b.

interface ZenTab extends XULElement {
  readonly style: CSSStyleDeclaration;
  readonly label: string;
  readonly pinned: boolean;
  readonly closing: boolean;
  readonly group: ZenTabGroup | null;
  /** The tab whose page opened this one; absent for a tab opened from the toolbar or a shortcut. */
  readonly openerTab?: ZenTab | null;
  readonly linkedBrowser?: { readonly currentURI?: { readonly spec: string } };
}

interface ZenTabGroup extends XULElement {
  readonly id: string;
  label: string;
  readonly pinned?: boolean;
  /** True for a Zen folder, which lives among pinned tabs. */
  readonly isZenFolder?: boolean;
  readonly tabs: readonly ZenTab[];
  addTabs(tabs: readonly ZenTab[]): void;
}

interface XULElement extends Element {
  hidden: boolean;
}

interface Document {
  createXULElement(name: string): XULElement;
}

declare const gBrowser: {
  readonly tabs: readonly ZenTab[];
  readonly tabGroups?: readonly ZenTabGroup[];
  readonly selectedTabs: readonly ZenTab[];
  readonly tabContainer: EventTarget;
  moveTabAfter(tab: ZenTab, after: ZenTab): void;
  addTabGroup(tabs: readonly ZenTab[], options: { label: string; insertBefore?: ZenTab }): ZenTabGroup | null;
};

declare const gZenWorkspaces: { readonly activeWorkspace?: string } | undefined;

interface PrefBranch {
  readonly PREF_STRING: number;
  readonly PREF_BOOL: number;
  getPrefType(name: string): number;
  getStringPref(name: string, fallback: string): string;
  getBoolPref(name: string, fallback: boolean): boolean;
  setStringPref(name: string, value: string): void;
  setBoolPref(name: string, value: boolean): void;
  addObserver(name: string, observer: { observe(): void }): void;
  removeObserver(name: string, observer: { observe(): void }): void;
}

declare namespace Services {
  const prefs: PrefBranch;
  const prompt: { alert(parent: Window | null, title: string, text: string): void };
}

declare const IOUtils: {
  readJSON(path: string): Promise<unknown>;
  writeJSON(path: string, value: unknown): Promise<unknown>;
  remove(path: string, options?: { ignoreAbsent?: boolean }): Promise<void>;
};

declare const PathUtils: {
  readonly profileDir: string;
  join(...parts: string[]): string;
};

interface ZenTidyHandle {
  tidy(): Promise<unknown>;
  stop(): void;
  readMemory(): Promise<unknown>;
  clearMemory(spaceId?: string): Promise<void>;
}

interface Window {
  gBrowser?: unknown;
  gZenTidy?: ZenTidyHandle;
}

// --- The extension's privileged half (src/extension/api.ts) ---

interface ChromeWindow extends Window {
  readonly closed: boolean;
  readonly gZenWorkspaces?: { getWorkspaceFromId?(id: string): { readonly name?: string } | undefined };
}

interface WindowListener {
  onOpenWindow(xulWindow: { readonly docShell: { readonly domWindow: ChromeWindow } }): void;
  onCloseWindow(): void;
}

declare namespace Services {
  const wm: {
    getEnumerator(type: string): Iterable<ChromeWindow>;
    getMostRecentWindow(type: string): ChromeWindow | null;
    addListener(listener: WindowListener): void;
    removeListener(listener: WindowListener): void;
  };
  const obs: { notifyObservers(subject: null, topic: string): void };
}

declare const Cu: {
  Sandbox(principal: Window, options: { sandboxPrototype: Window; wantXrays: boolean }): object;
  evalInSandbox(source: string, sandbox: object, version: string, filename: string, line: number): unknown;
};

declare class ExtensionAPI {
  readonly extension: { readonly rootURI: { resolve(path: string): string } };
}

// --- The extension's settings page (src/extension/options.ts) ---

declare const browser: {
  readonly zenTidy: {
    getSettings(): Promise<Record<string, string | boolean>>;
    setSetting(key: string, value: string | boolean): Promise<void>;
    getMemory(): Promise<string>;
    clearMemory(spaceId?: string): Promise<void>;
  };
};
