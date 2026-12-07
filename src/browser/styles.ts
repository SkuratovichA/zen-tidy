export const BUTTON_CLASS = "zen-tidy-button";
export const ROW_SELECTOR = ".pinned-tabs-container-separator";

// The button itself needs no rule: it inherits the look of Clear from Zen's
// `.pinned-tabs-container-separator toolbarbutton`. These rules only keep it
// readable and out of reach while it says what a tidy is doing. Nothing moves:
// the word on the button is the whole sign.
export const CSS = `
${ROW_SELECTOR} .${BUTTON_CLASS}[state="running"] {
  pointer-events: none !important;
}
${ROW_SELECTOR} .${BUTTON_CLASS}:not([state="idle"]) .toolbarbutton-text {
  opacity: 1 !important;
}
`;
