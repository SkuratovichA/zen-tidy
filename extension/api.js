/* global ExtensionAPI, Services, Cu */
"use strict";

// The privileged half of the extension. It loads zen-tidy.uc.js, the same file
// the Sine mod ships, into every browser window, and gives the settings page
// access to the mod's preferences and memory.

const PREF = "zen-tidy.";
const SETTINGS = {
  provider: "claude",
  api_key: "",
  model: "",
  effort: "low",
  base_url: "",
  prompt: "",
  url_mode: "path",
  use_memory: true,
};

this.zenTidy = class extends ExtensionAPI {
  #listener = null;

  #windows() {
    return [...Services.wm.getEnumerator("navigator:browser")];
  }

  #source = null;

  // loadSubScript refuses jar:file: and moz-extension: addresses ("Trying to load
  // untrusted URI"), so the script's text is read once and evaluated in a
  // sandbox whose prototype is the browser window.
  #inject(win) {
    const load = async () => {
      if (win.closed || win.gZenTidy || !win.gBrowser) return;
      const url = this.extension.rootURI.resolve("zen-tidy.uc.js");
      this.#source ??= await (await win.fetch(url)).text();
      if (win.closed || win.gZenTidy) return;
      const sandbox = Cu.Sandbox(win, { sandboxPrototype: win, wantXrays: false });
      Cu.evalInSandbox(this.#source, sandbox, "latest", url, 1);
    };
    const run = () => load().catch(error => console.error("Zen Tidy failed to load", error));
    if (win.document.readyState === "complete") run();
    else win.addEventListener("load", run, { once: true });
  }

  onShutdown(isAppShutdown) {
    if (isAppShutdown) return;
    if (this.#listener) Services.wm.removeListener(this.#listener);
    for (const win of this.#windows()) win.gZenTidy?.stop();
    // The next version must not be served from the startup cache.
    Services.obs.notifyObservers(null, "startupcache-invalidate");
  }

  getAPI() {
    const mod = () => {
      const win = Services.wm.getMostRecentWindow("navigator:browser");
      if (!win?.gZenTidy) throw new Error("Zen Tidy is not loaded in a browser window.");
      return win;
    };
    return {
      zenTidy: {
        start: async () => {
          for (const win of this.#windows()) this.#inject(win);
          if (this.#listener) return;
          this.#listener = {
            onOpenWindow: xulWindow => {
              const win = xulWindow.docShell.domWindow;
              win.addEventListener(
                "load",
                () => {
                  if (win.document.documentElement.getAttribute("windowtype") === "navigator:browser") this.#inject(win);
                },
                { once: true }
              );
            },
            onCloseWindow() {},
          };
          Services.wm.addListener(this.#listener);
        },

        getSettings: async () => {
          const settings = {};
          for (const [name, fallback] of Object.entries(SETTINGS)) {
            settings[name] =
              typeof fallback === "boolean"
                ? Services.prefs.getBoolPref(PREF + name, fallback)
                : Services.prefs.getStringPref(PREF + name, fallback);
          }
          return settings;
        },

        setSetting: async (name, value) => {
          if (!(name in SETTINGS) || typeof value !== typeof SETTINGS[name]) {
            throw new Error(`Zen Tidy has no setting "${name}" of that type.`);
          }
          if (typeof value === "boolean") Services.prefs.setBoolPref(PREF + name, value);
          else Services.prefs.setStringPref(PREF + name, value);
        },

        // Returned as JSON text: the memory object lives in another compartment.
        getMemory: async () => {
          const win = mod();
          const memory = await win.gZenTidy.readMemory();
          const spaces = Object.entries(memory.spaces).map(([id, { examples }]) => {
            let name = id;
            try {
              name = win.gZenWorkspaces.getWorkspaceFromId(id)?.name || id;
            } catch {}
            return { id, name, examples };
          });
          return JSON.stringify(spaces);
        },

        clearMemory: async spaceId => {
          await mod().gZenTidy.clearMemory(spaceId || undefined);
        },
      },
    };
  }
};
