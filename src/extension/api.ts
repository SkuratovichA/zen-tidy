import { isRecord } from "../core/domain.ts";
import { SETTINGS, acceptsValue, specOf } from "../core/settings.ts";
import type { SettingSpec, SettingValue } from "../core/settings.ts";

// The privileged half of the extension. It loads zen-tidy.uc.js, the same file
// the Sine mod ships, into every browser window, and gives the settings page
// access to the mod's preferences and memory.

const BROWSER_WINDOW = "navigator:browser";
const SCRIPT = "zen-tidy.uc.js";

const readSetting = (spec: SettingSpec): SettingValue =>
  spec.kind === "toggle" ? Services.prefs.getBoolPref(spec.pref, spec.default) : Services.prefs.getStringPref(spec.pref, spec.default);

function loadedWindow(): ChromeWindow & { gZenTidy: ZenTidyHandle } {
  const win = Services.wm.getMostRecentWindow(BROWSER_WINDOW);
  if (!win?.gZenTidy) throw new Error("Zen Tidy is not loaded in a browser window.");
  return Object.assign(win, { gZenTidy: win.gZenTidy });
}

export class zenTidy extends ExtensionAPI {
  #listener: WindowListener | null = null;
  #source: string | null = null;

  // loadSubScript refuses jar:file: and moz-extension: addresses ("Trying to load untrusted URI"), so the
  // script's text is read once and evaluated in a sandbox whose prototype is the browser window.
  #inject(win: ChromeWindow): void {
    const load = async (): Promise<void> => {
      if (win.closed || win.gZenTidy || !win.gBrowser) return;
      const url = this.extension.rootURI.resolve(SCRIPT);
      this.#source ??= await (await win.fetch(url)).text();
      if (win.closed || win.gZenTidy) return;
      Cu.evalInSandbox(this.#source, Cu.Sandbox(win, { sandboxPrototype: win, wantXrays: false }), "latest", url, 1);
    };
    const run = (): void => void load().catch((error: unknown) => console.error("Zen Tidy failed to load", error));
    if (win.document.readyState === "complete") run();
    else win.addEventListener("load", run, { once: true });
  }

  onShutdown(isAppShutdown: boolean): void {
    if (isAppShutdown) return;
    if (this.#listener) Services.wm.removeListener(this.#listener);
    for (const win of Services.wm.getEnumerator(BROWSER_WINDOW)) win.gZenTidy?.stop();
    // The next version must not be served from the startup cache.
    Services.obs.notifyObservers(null, "startupcache-invalidate");
  }

  getAPI() {
    return {
      zenTidy: {
        start: async (): Promise<void> => {
          for (const win of Services.wm.getEnumerator(BROWSER_WINDOW)) this.#inject(win);
          if (this.#listener) return;
          this.#listener = {
            onOpenWindow: xulWindow => {
              const win = xulWindow.docShell.domWindow;
              const whenLoaded = (): void => {
                if (win.document.documentElement.getAttribute("windowtype") === BROWSER_WINDOW) this.#inject(win);
              };
              win.addEventListener("load", whenLoaded, { once: true });
            },
            onCloseWindow() {},
          };
          Services.wm.addListener(this.#listener);
        },

        getSettings: async (): Promise<Record<string, SettingValue>> =>
          Object.fromEntries(SETTINGS.map(spec => [spec.key, readSetting(spec)])),

        setSetting: async (key: string, value: SettingValue): Promise<void> => {
          const spec = specOf(key);
          if (!spec || !acceptsValue(spec, value)) throw new Error(`Zen Tidy cannot store that value for "${key}".`);
          if (typeof value === "boolean") Services.prefs.setBoolPref(spec.pref, value);
          else Services.prefs.setStringPref(spec.pref, value);
        },

        // Returned as JSON text: the memory object lives in another compartment.
        getMemory: async (): Promise<string> => {
          const win = loadedWindow();
          const memory = await win.gZenTidy.readMemory();
          const spaces = isRecord(memory) && isRecord(memory.spaces) ? memory.spaces : {};
          return JSON.stringify(
            Object.entries(spaces).map(([id, space]) => ({
              id,
              name: win.gZenWorkspaces?.getWorkspaceFromId?.(id)?.name || id,
              examples: isRecord(space) && Array.isArray(space.examples) ? space.examples : [],
            })),
          );
        },

        checkConnection: (): Promise<string> => loadedWindow().gZenTidy.check(),
        listModels: (): Promise<string> => loadedWindow().gZenTidy.models(),

        clearMemory: async (spaceId?: string): Promise<void> => {
          await loadedWindow().gZenTidy.clearMemory(spaceId || undefined);
        },
      },
    };
  }
}
