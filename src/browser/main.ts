import { CLEAR_MEMORY_PREF, readSettings } from "../core/settings.ts";
import { tidy } from "../core/tidy.ts";
import { createButtons } from "./button.ts";
import { followOpener } from "./follow.ts";
import { CSS } from "./styles.ts";
import { clearMemory, prefs, readMemory, zenPorts } from "./zen.ts";

// Entry point of the script that runs inside a Zen browser window, loaded
// either by Sine or by the extension's privileged half.

const STYLE_ID = "zen-tidy-style";

function start(): void {
  const run = () => tidy(zenPorts);
  const buttons = createButtons(run);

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
      buttons.ensure();
    });
  });
  observer.observe(document.getElementById("tabbrowser-tabs") ?? document.documentElement, { childList: true, subtree: true });
  buttons.ensure();

  // Sine's settings can only flip preferences, so "clear the memory" is a checkbox that unticks itself.
  const clearObserver = {
    observe(): void {
      if (!prefs.boolean(CLEAR_MEMORY_PREF, false)) return;
      void clearMemory().finally(() => Services.prefs.setBoolPref(CLEAR_MEMORY_PREF, false));
    },
  };
  Services.prefs.addObserver(CLEAR_MEMORY_PREF, clearObserver);

  const stopFollowing = followOpener(() => readSettings(prefs).followOpener);

  window.gZenTidy = {
    tidy: run,
    readMemory,
    clearMemory,
    /** Removes everything the mod added to this window. */
    stop(): void {
      observer.disconnect();
      stopFollowing();
      Services.prefs.removeObserver(CLEAR_MEMORY_PREF, clearObserver);
      zenPorts.sorting([]);
      buttons.remove();
      style.remove();
      delete window.gZenTidy;
    },
  };
}

if (window.gBrowser && !window.gZenTidy) {
  if (document.readyState === "complete") start();
  else window.addEventListener("load", start, { once: true });
}
