// Builds everything that is generated from src/:
//   zen-tidy.uc.js     the script Sine loads and the extension injects (committed: Sine installs from the repository)
//   preferences.json   Sine's settings form (committed)
//   dist/zen-tidy.xpi  the extension
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { build } from "esbuild";
import { P, match } from "ts-pattern";
import { CLEAR_MEMORY_PREF, SETTINGS } from "../src/core/settings.ts";
import type { SettingSpec } from "../src/core/settings.ts";

const USERSCRIPT_HEADER = `// ==UserScript==
// @name           Zen Tidy
// @description    A Tidy button next to Clear: an LLM sorts the loose tabs of the space into tab groups.
// @include        chrome://browser/content/browser.xhtml
// ==/UserScript==
// Generated from src/ by "pnpm build". Do not edit.`;

const common = { bundle: true, format: "iife", target: "firefox140", legalComments: "none", logLevel: "warning" } as const;

/** One entry of Sine's preferences.json. */
function sinePreference(spec: SettingSpec): Record<string, unknown> {
  const base = {
    property: spec.pref,
    label: spec.label,
    defaultValue: spec.default,
    ...(spec.description ? { description: spec.description } : {}),
  };
  return match(spec)
    .with({ kind: P.union("text", "secret", "longtext") }, text => ({ type: "string", ...base, placeholder: text.placeholder ?? "" }))
    .with({ kind: "choice" }, choice => ({ type: "dropdown", ...base, options: choice.options }))
    .with({ kind: "toggle" }, () => ({ type: "checkbox", ...base }))
    .exhaustive();
}

const clearMemoryPreference = {
  type: "checkbox",
  property: CLEAR_MEMORY_PREF,
  label: "Clear the memory now",
  defaultValue: false,
  description: "Tick to forget all remembered groups. The box unticks itself when done.",
};

rmSync("dist", { recursive: true, force: true });
mkdirSync("dist/xpi", { recursive: true });

await build({ ...common, entryPoints: ["src/browser/main.ts"], outfile: "zen-tidy.uc.js", banner: { js: USERSCRIPT_HEADER } });
await build({
  ...common,
  entryPoints: ["src/extension/api.ts"],
  outfile: "dist/xpi/api.js",
  globalName: "__zenTidyApi",
  // An experiment script hands its API class over by assigning it to its scope object.
  footer: { js: "this.zenTidy = __zenTidyApi.zenTidy;" },
});
await build({ ...common, entryPoints: ["src/extension/options.ts"], outfile: "dist/xpi/options.js" });

writeFileSync("preferences.json", `${JSON.stringify([...SETTINGS.map(sinePreference), clearMemoryPreference], null, 2)}\n`);

cpSync("extension", "dist/xpi", { recursive: true });
cpSync("zen-tidy.uc.js", "dist/xpi/zen-tidy.uc.js");
execFileSync("zip", ["-q", "-X", "-r", "../zen-tidy.xpi", "."], { cwd: "dist/xpi" });
rmSync("dist/xpi", { recursive: true });
console.log("zen-tidy.uc.js, preferences.json, dist/zen-tidy.xpi");
