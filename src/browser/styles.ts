export const BUTTON_CLASS = "zen-tidy-button";
export const ROW_SELECTOR = ".pinned-tabs-container-separator";

// The button itself needs no rule: it inherits the look of Clear from Zen's
// `.pinned-tabs-container-separator toolbarbutton`. These rules are only the
// "something is happening" part.
export const CSS = `
${ROW_SELECTOR} .${BUTTON_CLASS}[state="running"] {
  pointer-events: none !important;
}
${ROW_SELECTOR} .${BUTTON_CLASS}:not([state="idle"]) .toolbarbutton-text {
  opacity: 1 !important;
}
${ROW_SELECTOR} .${BUTTON_CLASS}[state="running"] .toolbarbutton-text {
  background: linear-gradient(90deg, currentColor 0%, currentColor 35%, transparent 50%, currentColor 65%, currentColor 100%) 0 0 / 300% 100%;
  background-clip: text;
  -webkit-text-fill-color: transparent;
  animation: zen-tidy-sweep 1.1s linear infinite;
}
${ROW_SELECTOR}:has(.${BUTTON_CLASS}[state="running"]) toolbarseparator {
  background: linear-gradient(90deg, var(--zen-pinned-separator-color) 0%, var(--zen-primary-color, AccentColor) 50%, var(--zen-pinned-separator-color) 100%) 0 0 / 200% 100%;
  animation: zen-tidy-sweep 1.1s linear infinite;
}
@keyframes zen-tidy-sweep {
  from { background-position: 100% 0; }
  to { background-position: -100% 0; }
}
@media (prefers-reduced-motion: reduce) {
  ${ROW_SELECTOR} .${BUTTON_CLASS} .toolbarbutton-text,
  ${ROW_SELECTOR} toolbarseparator {
    animation: none !important;
  }
}
`;
