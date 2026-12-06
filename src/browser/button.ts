import { detailOf, tryCatch } from "../core/domain.ts";
import { match } from "ts-pattern";
import { describeFailure } from "../core/tidy.ts";
import type { TidyOutcome } from "../core/tidy.ts";
import { BUTTON_CLASS, ROW_SELECTOR } from "./styles.ts";

const CLEAR_SELECTOR = ".zen-workspace-close-unpinned-tabs-button";
/** How long the result stays on the button before it says "Tidy" again. */
const RESULT_SHOWN_MS = 2500;

/** What the button is doing. Every Tidy button in the window shows the same state. */
export type ButtonState =
  | { readonly kind: "idle" }
  | { readonly kind: "running" }
  | { readonly kind: "finished"; readonly outcome: TidyOutcome };

interface Face {
  readonly label: string;
  readonly tooltip: string;
  readonly disabled: boolean;
}

const face = (state: ButtonState): Face =>
  match(state)
    .with({ kind: "idle" }, () => ({ label: "Tidy", tooltip: "Sort unpinned tabs into groups", disabled: false }))
    .with({ kind: "running" }, () => ({ label: "Tidying", tooltip: "Sorting your tabs...", disabled: true }))
    .with({ kind: "finished", outcome: { kind: "tidied" } }, ({ outcome }) => ({
      label: `Tidied ${outcome.grouped}`,
      tooltip: `Tidied ${outcome.grouped} tabs into ${outcome.groups} groups`,
      disabled: false,
    }))
    .with({ kind: "finished", outcome: { kind: "nothing-to-do" } }, () => ({
      label: "Nothing to tidy",
      tooltip: "No loose tabs that belong together",
      disabled: false,
    }))
    .with({ kind: "finished", outcome: { kind: "failed" } }, ({ outcome }) => ({
      label: "Tidy failed",
      tooltip: describeFailure(outcome.failure),
      disabled: false,
    }))
    .exhaustive();

const buttons = (): XULElement[] => [...document.querySelectorAll<XULElement>(`.${BUTTON_CLASS}`)];

function paint(button: XULElement, state: ButtonState): void {
  const { label, tooltip, disabled } = face(state);
  button.setAttribute("state", state.kind);
  button.setAttribute("label", label);
  button.setAttribute("tooltiptext", tooltip);
  button.toggleAttribute("disabled", disabled);
}

/** The Tidy buttons of one window: one per space, all showing one state. */
export function createButtons(run: () => Promise<TidyOutcome>) {
  let state: ButtonState = { kind: "idle" };
  let resetTimer: number | undefined;

  const show = (next: ButtonState): void => {
    state = next;
    for (const button of buttons()) paint(button, state);
  };

  async function press(): Promise<void> {
    if (state.kind === "running") return;
    window.clearTimeout(resetTimer);
    show({ kind: "running" });
    const ran = await tryCatch(run);
    const outcome: TidyOutcome = ran.ok ? ran.value : { kind: "failed", failure: { kind: "unexpected", detail: detailOf(ran.problem) } };
    show({ kind: "finished", outcome });
    if (outcome.kind === "failed") Services.prompt.alert(window, "Zen Tidy", describeFailure(outcome.failure));
    resetTimer = window.setTimeout(() => show({ kind: "idle" }), RESULT_SHOWN_MS);
  }

  /** Puts a Tidy button right before Clear in every separator row that lacks one. Zen builds the rows lazily, one per space. */
  function ensure(): void {
    for (const row of document.querySelectorAll(ROW_SELECTOR)) {
      if (row.querySelector(`.${BUTTON_CLASS}`)) continue;
      const button = document.createXULElement("toolbarbutton");
      button.className = BUTTON_CLASS;
      button.addEventListener("command", () => void press());
      paint(button, state);
      const clear = row.querySelector(CLEAR_SELECTOR);
      if (clear) clear.before(button);
      else row.append(button);
    }
  }

  function remove(): void {
    window.clearTimeout(resetTimer);
    for (const button of buttons()) button.remove();
  }

  return { ensure, remove, press };
}
