import { P, match } from "ts-pattern";
import { fail, isRecord, ok, tryCatch } from "../core/domain.ts";
import type { Result } from "../core/domain.ts";
import { CONNECTION_ENDS_AT, SETTINGS } from "../core/settings.ts";
import type { SettingSpec, SettingValue, TextSpec } from "../core/settings.ts";

// The settings page. Its fields are drawn from the same table the mod reads its preferences by.

const api = browser.zenTidy;

const MODELS_LIST = "models";

/** What the mod answered through the extension API: JSON text of a Result whose problem is already a sentence. */
const readReport = (text: string): Result<unknown, string> => {
  const parsed = tryCatch<unknown>(() => JSON.parse(text));
  if (!parsed.ok || !isRecord(parsed.value)) return fail("Zen Tidy gave no answer.");
  return parsed.value.ok === true ? ok(parsed.value.value) : fail(String(parsed.value.problem));
};

const afterChange: (() => void)[] = [];

/** Stores one setting, then lets the parts of the page that depend on the settings catch up. */
async function store(key: string, value: SettingValue): Promise<void> {
  await api.setSetting(key, value);
  for (const react of afterChange) react();
}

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
  if (spec.suggest === "models") input.setAttribute("list", MODELS_LIST);
  input.placeholder = spec.placeholder ?? "";
  input.value = value;
  input.addEventListener("change", () => void store(spec.key, input.value));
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
      select.addEventListener("change", () => void store(choice.key, select.value));
      return select;
    })
    .with({ kind: "toggle" }, toggle => {
      const box = element("input");
      box.type = "checkbox";
      box.checked = value === true;
      box.addEventListener("change", () => void store(toggle.key, box.checked));
      return box;
    })
    .exhaustive();

/** Says under the model field whether the provider knows the chosen model, and feeds the field its suggestions. */
function modelAdvice(root: HTMLElement, modelOf: () => string): void {
  const list = element("datalist");
  list.id = MODELS_LIST;
  const note = element("small", "", "advice");
  root.append(list, note);
  let latest = 0;
  const refresh = async (): Promise<void> => {
    const turn = ++latest;
    const models = readReport(await api.listModels());
    if (turn !== latest) return;
    const names = models.ok && Array.isArray(models.value) ? models.value.filter(name => typeof name === "string") : [];
    list.replaceChildren(...names.map(name => new Option(name, name)));
    const model = modelOf().trim();
    const unknown = Boolean(model) && names.length > 0 && !names.includes(model);
    note.className = !models.ok || unknown ? "advice bad" : "advice";
    note.textContent = !models.ok
      ? `Could not list the models. ${models.problem}`
      : unknown
        ? `"${model}" is not among this provider's ${names.length} models.`
        : names.length
          ? `${names.length} models available; start typing to pick one.`
          : "";
  };
  afterChange.push(() => void refresh());
  void refresh();
}

/** A button that sends one tiny real request with the settings as they are and says what came back. */
function connectionTest(root: HTMLElement): void {
  const row = element("div", "", "test");
  const button = element("button", "Test connection");
  const verdict = element("span", "", "advice");
  button.addEventListener("click", () => {
    button.disabled = true;
    verdict.className = "advice";
    verdict.textContent = "Asking the model...";
    void api.checkConnection().then(text => {
      const result = readReport(text);
      button.disabled = false;
      verdict.className = result.ok ? "advice good" : "advice bad";
      verdict.textContent = result.ok ? "Works: the key and the model are accepted." : result.problem;
    });
  });
  afterChange.push(() => {
    verdict.textContent = "";
  });
  row.append(button, verdict);
  root.append(row);
}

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
    if (spec.kind === "text" && spec.suggest === "models" && input instanceof HTMLInputElement) modelAdvice(root, () => input.value);
    if (spec.key === CONNECTION_ENDS_AT) connectionTest(root);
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
