import { P, match } from "ts-pattern";
import { isRecord } from "../core/domain.ts";
import { SETTINGS } from "../core/settings.ts";
import type { SettingSpec, SettingValue, TextSpec } from "../core/settings.ts";

// The settings page. Its fields are drawn from the same table the mod reads its preferences by.

const api = browser.zenTidy;

function element<Tag extends keyof HTMLElementTagNameMap>(tag: Tag, text = "", className = ""): HTMLElementTagNameMap[Tag] {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function textControl(spec: TextSpec, value: string): HTMLElement {
  const input = spec.kind === "longtext" ? element("textarea") : element("input");
  if (input instanceof HTMLInputElement) {
    input.type = spec.kind === "secret" ? "password" : "text";
    input.autocomplete = "off";
  }
  input.placeholder = spec.placeholder ?? "";
  input.value = value;
  input.addEventListener("change", () => void api.setSetting(spec.key, input.value));
  return input;
}

/** The control of one setting, wired to store what the user enters. */
const control = (spec: SettingSpec, value: SettingValue): HTMLElement =>
  match(spec)
    .with({ kind: P.union("text", "secret", "longtext") }, text => textControl(text, String(value)))
    .with({ kind: "choice" }, choice => {
      const select = element("select");
      for (const option of choice.options) select.append(new Option(option.label, option.value));
      select.value = String(value);
      select.addEventListener("change", () => void api.setSetting(choice.key, select.value));
      return select;
    })
    .with({ kind: "toggle" }, toggle => {
      const box = element("input");
      box.type = "checkbox";
      box.checked = value === true;
      box.addEventListener("change", () => void api.setSetting(toggle.key, box.checked));
      return box;
    })
    .exhaustive();

async function renderSettings(root: HTMLElement): Promise<void> {
  const stored = await api.getSettings();
  const specs: readonly SettingSpec[] = SETTINGS;
  for (const spec of specs) {
    const field = element("label", "", spec.kind === "toggle" ? "inline" : "");
    const input = control(spec, stored[spec.key] ?? spec.default);
    if (spec.kind === "toggle") field.append(input, spec.label);
    else field.append(spec.label, input);
    root.append(field);
    if (spec.description) root.append(element("small", spec.description));
  }
}

interface SpaceView {
  readonly id: string;
  readonly name: string;
  readonly examples: readonly unknown[];
}

const isSpaceView = (value: unknown): value is SpaceView =>
  isRecord(value) && typeof value.id === "string" && typeof value.name === "string" && Array.isArray(value.examples);

function exampleView(example: unknown): HTMLElement | null {
  if (!isRecord(example) || typeof example.name !== "string" || !Array.isArray(example.tabs)) return null;
  const box = element("div", "", "example");
  const title = element("div", example.name, "name");
  if (example.corrected === true) title.append(element("span", " (corrected by you)", "corrected"));
  const list = element("ul");
  for (const tab of example.tabs) {
    if (!isRecord(tab) || typeof tab.title !== "string") continue;
    const row = element("li");
    row.title = typeof tab.url === "string" ? `${tab.title}\n${tab.url}` : tab.title;
    row.append(element("span", tab.title, "tab-title"));
    if (typeof tab.url === "string") row.append(element("span", tab.url, "tab-url"));
    list.append(row);
  }
  if (example.more === true) list.append(element("li", "..."));
  box.append(title, list);
  return box;
}

async function renderMemory(root: HTMLElement): Promise<void> {
  root.replaceChildren();
  const parsed: unknown = await api.getMemory().then(JSON.parse, () => []);
  const spaces = Array.isArray(parsed) ? parsed.filter(isSpaceView) : [];
  if (!spaces.length) {
    root.append(element("small", "Nothing remembered yet."));
    return;
  }
  for (const space of spaces) {
    const box = element("div", "", "space");
    const header = element("header");
    const forget = element("button", "Forget this space");
    forget.addEventListener("click", () => void api.clearMemory(space.id).then(() => renderMemory(root)));
    header.append(element("span", space.name), forget);
    box.append(header, ...space.examples.flatMap(example => exampleView(example) ?? []));
    root.append(box);
  }
}

const settingsRoot = document.getElementById("settings");
const memoryRoot = document.getElementById("memory");
if (settingsRoot) void renderSettings(settingsRoot);
if (memoryRoot) void renderMemory(memoryRoot);
