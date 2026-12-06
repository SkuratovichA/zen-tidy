import { SORTING_ATTRIBUTE } from "./zen.ts";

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
.tabbrowser-tab[${SORTING_ATTRIBUTE}] .tab-background {
  animation: zen-tidy-breathe 1.2s ease-in-out infinite;
  animation-delay: var(--zen-tidy-delay, 0ms);
}
@keyframes zen-tidy-sweep {
  from { background-position: 100% 0; }
  to { background-position: -100% 0; }
}
@keyframes zen-tidy-breathe {
  50% { background-color: color-mix(in srgb, var(--zen-primary-color, AccentColor) 22%, transparent); }
}
@media (prefers-reduced-motion: reduce) {
  ${ROW_SELECTOR} .${BUTTON_CLASS} .toolbarbutton-text,
  ${ROW_SELECTOR} toolbarseparator,
  .tabbrowser-tab[${SORTING_ATTRIBUTE}] .tab-background {
    animation: none !important;
  }
}
`;
